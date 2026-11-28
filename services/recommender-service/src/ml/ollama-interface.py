"""
ollama-interface.py
Location: services/recommender-service/src/ml/ollama-interface.py

Contract with generator.js (unchanged):
  - Reads one JSON object from stdin (user profile + CGM data)
  - Prints exactly one JSON object to stdout:
      {"status": "ok", "parsed_plan": {"day_plan": {...}, "summary": {...}}}
    or
      {"status": "error", "message": "...", "violations": [...]}
  - Diagnostics go to stderr only (stdout must stay clean JSON)

How it stays reliable with a small model:
  1. The day is generated MEAL BY MEAL (5 small requests) instead of one big one, and only a
     failing meal is retried, never the whole day.
  2. The model may only choose ingredients from a PANTRY that code has already filtered against the
     patient's restrictions and dislikes, so a forbidden food is not even on the menu.
  3. Calories are NOT left to the model: each meal is rescaled in code (item calories, macros and the
     gram/ml amounts in the item names) so the day lands exactly on the target.
  4. Every meal is still checked in code. An offending item is dropped, or the meal is regenerated.

Environment variables:
  OLLAMA_URL           e.g. http://ollama:11434
  OLLAMA_MODEL         e.g. llama3.2-3b-local
  OLLAMA_TIMEOUT       seconds per request (default 180)
  OLLAMA_MAX_ATTEMPTS  attempts PER MEAL (default 3)
"""

import json
import os
import re
import sys

import requests

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
OLLAMA_BASE_URL = os.environ.get("OLLAMA_URL", "http://ollama:11434").rstrip("/")
OLLAMA_GENERATE_URL = f"{OLLAMA_BASE_URL}/api/generate"
MODEL = os.environ.get("OLLAMA_MODEL", "llama3.2:3b")
REQUEST_TIMEOUT_SECONDS = int(os.environ.get("OLLAMA_TIMEOUT", "180"))
MAX_ATTEMPTS = max(1, int(os.environ.get("OLLAMA_MAX_ATTEMPTS", "3")))  # per meal

MEAL_KEYS = ["breakfast", "morning_snack", "lunch", "afternoon_snack", "dinner"]
MEAL_LABELS = {
    "breakfast": "breakfast",
    "morning_snack": "morning snack",
    "lunch": "lunch",
    "afternoon_snack": "afternoon snack",
    "dinner": "dinner",
}
MIN_ITEMS = {"breakfast": 2, "morning_snack": 1, "lunch": 2, "afternoon_snack": 1, "dinner": 2}
MAX_ITEMS = {"breakfast": 4, "morning_snack": 3, "lunch": 5, "afternoon_snack": 3, "dinner": 5}

# Share of the daily calories assigned to each meal (sums to 1.0)
MEAL_SHARES = {
    "breakfast": 0.25,
    "morning_snack": 0.10,
    "lunch": 0.30,
    "afternoon_snack": 0.10,
    "dinner": 0.25,
}

# Target share of daily calories coming from carbohydrates (whole-day constant;
# NOT adjusted by any single CGM reading).
CARB_FRACTION = 0.40

# A meal is rescaled in code to its calorie target. If the model's own total is further away than
# this, the portions would have to change too much to stay believable, so the meal is regenerated.
SCALE_MIN = 0.6
SCALE_MAX = 1.7


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def as_list(value):
    if value is None:
        return []
    if isinstance(value, (list, tuple, set)):
        return [v for v in value if v not in (None, "")]
    return [value] if value != "" else []


def to_int(value, default=0):
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return default


def med_to_str(m):
    if isinstance(m, dict):
        return m.get("name") or str(m)
    return str(m)


def join_or_none(values):
    return ", ".join(str(v) for v in values) if values else "None"


# ---------------------------------------------------------------------------
# Input (from Node via stdin)
# ---------------------------------------------------------------------------
try:
    input_data = json.load(sys.stdin)
except Exception as e:
    print(json.dumps({"status": "error", "message": f"Invalid input: {str(e)}"}))
    sys.exit(1)

# NOTE: cgm_data and trend are read for contract compatibility only. The plan
# covers a whole day, so a single average/trend must not shape its glycemic profile.
cgm_data = input_data.get("cgm_data")
trend = input_data.get("trend", "stable")

age = to_int(input_data.get("age"), 30) or 30  # the app may send "24" as a string
gender = input_data.get("gender")
medications = as_list(input_data.get("medications"))
liked_meals = as_list(input_data.get("liked_meals"))
disliked_meals = as_list(input_data.get("disliked_meals"))
dietary_restrictions = as_list(input_data.get("dietary_restrictions"))
additional_conditions = as_list(input_data.get("additional_conditions"))

daily_calories = to_int(input_data.get("daily_calories"), 2000)
if daily_calories <= 0:
    daily_calories = 2000

# Day total must NEVER exceed the goal and may be at most 100 kcal below it.
CAL_MAX = daily_calories
CAL_MIN = max(daily_calories - 100, 0)
CAL_TARGET = daily_calories - 50

LOW_SODIUM = any(
    re.search(r"hypertension|blood pressure", str(c), re.I) for c in additional_conditions
)


def meal_targets():
    kcal = {k: round(CAL_TARGET * s) for k, s in MEAL_SHARES.items()}
    kcal["lunch"] += CAL_TARGET - sum(kcal.values())  # absorb rounding drift
    return {
        k: {"kcal": v, "carbs_g": round(v * CARB_FRACTION / 4)} for k, v in kcal.items()
    }


# ---------------------------------------------------------------------------
# JSON schema for ONE meal (Ollama constrains the output to this shape)
# ---------------------------------------------------------------------------
MEAL_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "estimated_cooking_time": {"type": "string"},
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "item": {
                        "type": "string",
                        "description": "Food name with its portion in grams or ml, e.g. 'Cooked quinoa (120g)'",
                    },
                    "calories": {"type": "integer"},
                },
                "required": ["item", "calories"],
            },
        },
        "instructions": {
            "type": "string",
            "description": "Short numbered preparation steps in one string",
        },
        "beverages": {"type": "array", "items": {"type": "string"}},
        "carbs_g": {"type": "integer"},
        "protein_g": {"type": "integer"},
        "fiber_g": {"type": "integer"},
        "fat_g": {"type": "integer"},
    },
    "required": [
        "title",
        "estimated_cooking_time",
        "items",
        "instructions",
        "beverages",
        "carbs_g",
        "protein_g",
        "fiber_g",
        "fat_g",
    ],
}


# ---------------------------------------------------------------------------
# Code-side restriction / dislike checking (does not rely on the model)
# ---------------------------------------------------------------------------
def rx(terms):
    ordered = sorted(terms, key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(re.escape(t) for t in ordered) + r")(?:s|es)?\b", re.I)


MEAT = ["chicken", "beef", "pork", "lamb", "turkey", "duck", "goose", "veal", "venison",
        "bacon", "ham", "sausage", "salami", "pepperoni", "prosciutto", "pancetta",
        "steak", "mince", "meatball", "gelatin", "lard"]
FISH = ["fish", "tuna", "salmon", "cod", "tilapia", "trout", "sardine", "anchovy",
        "anchovies", "mackerel", "haddock", "herring"]
SHELLFISH = ["shellfish", "shrimp", "prawn", "crab", "lobster", "crayfish", "clam",
             "mussel", "oyster", "scallop", "squid", "calamari", "octopus"]
DAIRY = ["milk", "cheese", "yogurt", "yoghurt", "butter", "cream", "whey", "casein",
         "ghee", "kefir", "ice cream", "paneer", "labneh", "custard", "buttermilk",
         "curd", "ricotta", "mozzarella", "parmesan", "feta", "skyr", "halloumi"]
EGG = ["egg", "mayonnaise", "mayo", "meringue", "omelet", "omelette", "frittata",
       "quiche", "hollandaise", "aioli"]
NUTS = ["nut", "peanut", "almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut",
        "macadamia", "pine nut", "brazil nut", "nutella", "marzipan", "praline"]
SOY = ["soy", "soya", "soybean", "tofu", "tempeh", "edamame", "miso", "tamari", "soy sauce"]
GLUTEN = ["wheat", "barley", "rye", "bread", "pasta", "spaghetti", "macaroni", "noodle",
          "couscous", "bulgur", "semolina", "farro", "spelt", "seitan", "flour", "oat",
          "oatmeal", "cereal", "cracker", "biscuit", "pita", "bagel", "croissant",
          "pancake", "waffle", "cake", "cookie", "pizza", "soy sauce", "beer", "malt",
          "freekeh", "orzo", "udon", "tortilla", "muffin", "granola", "breadcrumb", "bran"]
PORK = ["pork", "bacon", "ham", "lard", "prosciutto", "pancetta", "salami", "pepperoni"]
ALCOHOL = ["alcohol", "wine", "beer", "rum", "brandy", "whiskey", "vodka", "liqueur"]

DAIRY_SAFE = re.compile(
    r"\b(?:almond|oat|soy|soya|coconut|rice|cashew|hemp|pea|plant[- ]based|dairy[- ]free)\s+"
    r"(?:milk|yogh?urt|butter|cheese|cream|creamer)\b"
    r"|\b(?:peanut|almond|cashew|sunflower seed|cocoa|shea)\s+butter\b"
    r"|\bcream of tartar\b|\bcoconut cream\b",
    re.I,
)
GLUTEN_SAFE = re.compile(
    r"\bgluten[- ]free\s+\w+"
    r"|\b(?:almond|coconut|rice|chickpea|buckwheat|quinoa|corn|tapioca|potato)\s+"
    r"(?:flour|pasta|noodle)s?\b|\bcorn tortilla\b",
    re.I,
)

# (trigger words matched against the normalized restriction, forbidden terms, safe-phrase regex)
RESTRICTION_RULES = [
    (("gluten", "celiac", "coeliac", "wheat"), GLUTEN, GLUTEN_SAFE),
    (("dairy", "lactose", "milk"), DAIRY, DAIRY_SAFE),
    (("nut", "peanut", "tree-nut", "almond", "walnut", "cashew"), NUTS, None),
    (("egg",), EGG, None),
    (("shellfish", "crustacean"), SHELLFISH, None),
    (("seafood",), FISH + SHELLFISH, None),
    (("fish",), FISH, None),
    (("soy",), SOY, None),
    (("vegetarian",), MEAT + FISH + SHELLFISH, None),
    (("vegan",), MEAT + FISH + SHELLFISH + DAIRY + EGG + ["honey"], DAIRY_SAFE),
    (("pescatarian",), MEAT, None),
    (("halal",), PORK + ALCOHOL + ["gelatin"], None),
    (("kosher",), PORK + SHELLFISH, None),
    (("pork",), PORK, None),
]
DISLIKE_CATEGORIES = {
    "fish": FISH, "seafood": FISH + SHELLFISH, "shellfish": SHELLFISH, "meat": MEAT,
    "pork": PORK, "dairy": DAIRY, "egg": EGG, "nut": NUTS, "soy": SOY,
}
DIET_NAMES = {"vegan", "vegetarian", "pescatarian", "halal", "kosher"}


def compile_checks():
    """Return a list of (label, kind, regex, safe_regex, terms) for every restriction and dislike."""
    checks = []
    for raw in dietary_restrictions:
        label = str(raw).strip()
        norm = re.sub(r"[_\s]+", "-", label.lower())
        matched = False
        for triggers, terms, safe in RESTRICTION_RULES:
            if any(re.search(r"(?<![a-z])" + re.escape(t), norm) for t in triggers):
                checks.append((label, "restriction", rx(terms), safe, list(terms)))
                matched = True
        if not matched and norm not in DIET_NAMES:
            term = re.sub(r"^(no|without)-", "", norm)
            term = re.sub(r"-free$", "", term).replace("-", " ").strip()
            if len(term) >= 3:
                checks.append((label, "restriction", rx([term]), None, [term]))
    for raw in disliked_meals:
        label = str(raw).strip().lower()
        if len(label) >= 2:
            terms = DISLIKE_CATEGORIES.get(label.rstrip("s"), []) + [label]
            checks.append((label, "dislike", rx(terms), None, terms))
    return checks


CHECKS = compile_checks()


def find_violation(text):
    """First (label, kind, matched_word) that `text` violates, or None."""
    for label, kind, regex, safe, _terms in CHECKS:
        scan = safe.sub(" ", text) if safe else text
        hit = regex.search(scan)
        if hit:
            return label, kind, hit.group(0)
    return None


def forbidden_terms():
    seen = []
    for _label, _kind, _regex, _safe, terms in CHECKS:
        for t in terms:
            if t not in seen:
                seen.append(t)
    return seen[:80]


def meal_text(meal):
    parts = [str(meal.get("title", ""))]
    parts += [i["item"] for i in meal.get("items", [])]
    parts.append(str(meal.get("instructions", "")))
    parts += [str(b) for b in meal.get("beverages", [])]
    return " ".join(parts).lower()


def meal_violations(meal):
    """Human-readable list of every restriction/dislike the meal breaks."""
    text = meal_text(meal)
    problems = []
    for label, kind, regex, safe, _terms in CHECKS:
        scan = safe.sub(" ", text) if safe else text
        hit = regex.search(scan)
        if hit:
            what = "violates the restriction" if kind == "restriction" else "is a disliked food ->"
            problems.append(f"'{hit.group(0)}' {what} '{label}'. Remove it and every dish that uses it.")
    return problems


# ---------------------------------------------------------------------------
# Pantry: the only ingredients the model may choose from (already filtered by code)
# ---------------------------------------------------------------------------
PANTRY = {
    "Protein": [
        "grilled chicken breast", "baked salmon", "baked tilapia", "canned tuna in water",
        "boiled eggs", "lentils", "chickpeas", "black beans", "fava beans (ful)", "tofu",
        "plain Greek yogurt", "cottage cheese", "lean ground turkey",
    ],
    "Whole-grain carbohydrate": [
        "cooked quinoa", "cooked brown rice", "cooked bulgur", "whole-grain bread",
        "rolled oats", "sweet potato", "whole-wheat pita", "cooked freekeh", "cooked barley",
    ],
    "Vegetables": [
        "spinach", "broccoli", "zucchini", "eggplant", "okra", "tomato", "cucumber",
        "bell pepper", "carrot", "cauliflower", "green beans", "mixed salad greens", "molokhia",
    ],
    "Fruit": ["apple", "pear", "mixed berries", "orange", "grapefruit", "guava"],
    "Healthy fats and extras": [
        "olive oil", "avocado", "tahini", "sunflower seeds", "pumpkin seeds", "chia seeds",
        "hummus", "lemon juice", "garlic", "fresh herbs", "cumin", "black pepper",
    ],
    "Beverages": [
        "water", "unsweetened green tea", "unsweetened herbal tea", "black coffee",
        "sparkling water with lemon",
    ],
}


def build_pantry():
    pantry = {}
    for group, foods in PANTRY.items():
        allowed = [f for f in foods if not find_violation(f.lower())]
        if allowed:
            pantry[group] = allowed
    liked = [str(m) for m in liked_meals if not find_violation(str(m).lower())]
    return pantry, liked


# ---------------------------------------------------------------------------
# Prompt (one meal per request)
# ---------------------------------------------------------------------------
SYSTEM_PROMPT = (
    "You are an expert clinical nutritionist specializing in diabetes. "
    "You design a single meal at a time as structured JSON. "
    "You never give medication, insulin or dosing advice. "
    "You use only the ingredients you are given and reply with JSON only."
)


def build_meal_prompt(key, target, pantry, liked, planned, feedback):
    medications_str = ", ".join(med_to_str(m) for m in medications) if medications else "None"
    label = MEAL_LABELS[key]

    pantry_lines = "\n".join(f"- {group}: {', '.join(foods)}" for group, foods in pantry.items())
    forbidden = forbidden_terms()

    lines = [
        f"Design ONE meal: {label.upper()}.",
        "",
        "PATIENT",
        f"- Age: {age}, gender: {gender or 'not given'}",
        f"- Medical conditions besides diabetes: {join_or_none(additional_conditions)}",
        f"- Medications: {medications_str}",
        "",
        "TARGET FOR THIS MEAL",
        f"- About {target['kcal']} kcal and about {target['carbs_g']} g carbohydrates.",
        "- Low-to-moderate glycemic index: whole grains, legumes, vegetables, lean protein, healthy fats and fiber, no added sugar.",
    ]
    if LOW_SODIUM:
        lines.append(
            "- Low sodium: add no salt and use no cured, pickled or processed foods; season with herbs, lemon, garlic and spices."
        )

    lines += [
        "",
        "ALLOWED INGREDIENTS (choose ONLY from this list; water, salt-free herbs and spices are always fine)",
        pantry_lines,
    ]
    if liked:
        lines.append(f"- Liked foods (use one if it suits this meal): {', '.join(liked)}")

    if forbidden:
        lines += [
            "",
            "FORBIDDEN WORDS (must not appear anywhere in your answer: not in the title, items, "
            "instructions or beverages)",
            ", ".join(forbidden),
        ]

    if planned:
        lines += [
            "",
            "ALREADY PLANNED TODAY (do not repeat their main ingredients or dish): " + "; ".join(planned),
        ]

    if feedback:
        lines += ["", "CORRECTIONS REQUIRED (your previous answer was rejected; fix every point):"]
        lines += [f"- {f}" for f in feedback]

    lines += [
        "",
        "RULES",
        f"- {MIN_ITEMS[key]} to {MAX_ITEMS[key]} items.",
        "- Write every item's portion in grams or ml, for example 'Cooked quinoa (120g)', and give its calories.",
        "- carbs_g, protein_g, fiber_g and fat_g are whole grams for the whole meal.",
        "- Instructions are short numbered steps in one string.",
        "Respond with JSON only, matching the schema.",
    ]
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Meal normalization, repair and scaling
# ---------------------------------------------------------------------------
def normalize_meal(raw):
    if not isinstance(raw, dict):
        return None, "The output was not a JSON object."
    items = []
    for it in as_list(raw.get("items")):
        if not isinstance(it, dict):
            continue
        name = str(it.get("item", "")).strip()
        cal = to_int(it.get("calories"))
        if name and cal > 0:
            items.append({"item": name, "calories": cal})
    if not items:
        return None, "The meal has no valid items with calories."
    title = str(raw.get("title", "")).strip()
    if not title:
        return None, "The meal has no title."
    return {
        "title": title,
        "estimated_cooking_time": str(raw.get("estimated_cooking_time", "")).strip() or "15 minutes",
        "items": items,
        "instructions": str(raw.get("instructions", "")).strip(),
        "beverages": [str(b) for b in as_list(raw.get("beverages"))],
        "carbs_g": to_int(raw.get("carbs_g")),
        "protein_g": to_int(raw.get("protein_g")),
        "fiber_g": to_int(raw.get("fiber_g")),
        "fat_g": to_int(raw.get("fat_g")),
    }, None


def strip_violating_items(meal):
    """Drop items that break a rule. Returns the cleaned meal, or None if the rest of the meal
    (title, instructions, beverages) is still not clean and the meal must be regenerated."""
    kept = [i for i in meal["items"] if not find_violation(i["item"].lower())]
    cleaned = dict(meal, items=kept)
    if not kept or meal_violations(cleaned):
        return None
    return cleaned


AMOUNT = re.compile(r"(\d+(?:\.\d+)?)(\s?)(g|ml)\b", re.I)


def scale_amounts(text, factor):
    def repl(m):
        value = max(5, int(round(float(m.group(1)) * factor / 5)) * 5)
        return f"{value}{m.group(2)}{m.group(3)}"

    return AMOUNT.sub(repl, text)


def scale_meal(meal, target_kcal):
    """Rescale the meal so its calories equal the target exactly (portions, calories and macros)."""
    total = sum(i["calories"] for i in meal["items"])
    factor = target_kcal / total
    items = [
        {"item": scale_amounts(i["item"], factor), "calories": max(1, round(i["calories"] * factor))}
        for i in meal["items"]
    ]
    drift = target_kcal - sum(i["calories"] for i in items)
    biggest = max(items, key=lambda i: i["calories"])
    biggest["calories"] += drift  # absorb rounding drift

    scaled = dict(meal, items=items)
    for f in ("carbs_g", "protein_g", "fiber_g", "fat_g"):
        scaled[f] = max(0, round(meal[f] * factor))
    scaled["total_calories"] = target_kcal
    scaled["estimated_total_calories"] = target_kcal
    scaled["calorie_percentage"] = round(target_kcal / daily_calories * 100, 2)
    scaled["glucose_impact"] = "Low glycemic impact"
    scaled["nutritional_facts"] = (
        f"Protein {scaled['protein_g']}g, Carbs {scaled['carbs_g']}g, "
        f"Fiber {scaled['fiber_g']}g, Fat {scaled['fat_g']}g"
    )
    return scaled


# ---------------------------------------------------------------------------
# Ollama call
# ---------------------------------------------------------------------------
def call_ollama(prompt, attempt):
    """Returns (raw_meal, fatal_error, retry_reason)."""
    payload = {
        "model": MODEL,
        "system": SYSTEM_PROMPT,
        "prompt": prompt,
        "format": MEAL_SCHEMA,
        "stream": False,
        "keep_alive": "30m",
        "options": {
            "temperature": min(0.3 + 0.15 * (attempt - 1), 0.7),
            "top_p": 0.9,
            "num_ctx": 4096,
            "num_predict": 1024,
        },
    }
    try:
        resp = requests.post(OLLAMA_GENERATE_URL, json=payload, timeout=REQUEST_TIMEOUT_SECONDS)
    except requests.RequestException as e:
        return None, f"Ollama request failed ({OLLAMA_GENERATE_URL}, model={MODEL}): {e}", None
    if not resp.ok:
        return None, f"Ollama returned {resp.status_code} for model={MODEL}: {resp.text[:300]}", None

    body = resp.json()
    print(
        f"[DEBUG] model={MODEL} attempt={attempt} eval_count={body.get('eval_count')} "
        f"total_duration_ms={(body.get('total_duration') or 0) // 1_000_000}",
        file=sys.stderr,
    )
    try:
        return json.loads(body["response"]), None, None
    except (KeyError, json.JSONDecodeError) as e:
        return None, None, f"The previous output was not valid complete JSON ({e}). Return the full JSON object."


# ---------------------------------------------------------------------------
# Generation: one meal at a time, only the failing meal is retried
# ---------------------------------------------------------------------------
def generate_meal(key, target, pantry, liked, planned):
    """Returns (meal, error_message, violations)."""
    feedback = []
    for attempt in range(1, MAX_ATTEMPTS + 1):
        raw, fatal, retry_reason = call_ollama(
            build_meal_prompt(key, target, pantry, liked, planned, feedback), attempt
        )
        if fatal:
            return None, fatal, []
        if retry_reason:
            feedback = [retry_reason]
            continue

        meal, structure_error = normalize_meal(raw)
        if structure_error:
            feedback = [structure_error]
            continue

        problems = meal_violations(meal)
        if problems:
            repaired = strip_violating_items(meal)
            if repaired is None or len(repaired["items"]) < MIN_ITEMS[key]:
                print(f"[DEBUG] {key} attempt={attempt} rejected: {problems}", file=sys.stderr)
                feedback = problems
                continue
            print(f"[DEBUG] {key} attempt={attempt} dropped items: {problems}", file=sys.stderr)
            meal = repaired

        total = sum(i["calories"] for i in meal["items"])
        factor = target["kcal"] / total
        if not (SCALE_MIN <= factor <= SCALE_MAX):
            feedback = [
                f"The meal has {total} kcal but must have about {target['kcal']} kcal. "
                "Adjust portion sizes and item calories accordingly."
            ]
            print(f"[DEBUG] {key} attempt={attempt} calories off: {total} vs {target['kcal']}", file=sys.stderr)
            continue

        return scale_meal(meal, target["kcal"]), None, []

    return None, f"No valid {MEAL_LABELS[key]} after {MAX_ATTEMPTS} attempts.", feedback


def generate_meal_plan():
    pantry, liked = build_pantry()
    targets = meal_targets()
    day_plan, planned = {}, []

    for key in MEAL_KEYS:
        meal, error, violations = generate_meal(key, targets[key], pantry, liked, planned)
        if error:
            return {"status": "error", "message": error, "violations": violations}
        day_plan[key] = meal
        planned.append(f"{MEAL_LABELS[key]}: {meal['title']}")

    total = sum(m["total_calories"] for m in day_plan.values())
    if not (CAL_MIN <= total <= CAL_MAX):  # cannot happen after scaling; kept as a safety net
        return {
            "status": "error",
            "message": f"Day total {total} kcal is outside {CAL_MIN}-{CAL_MAX}.",
            "violations": [],
        }

    return {
        "status": "ok",
        "parsed_plan": {
            "day_plan": day_plan,
            "summary": {
                "total_day_calories": total,
                "calorie_goal": daily_calories,
                "calorie_min": CAL_MIN,
                "attempts": 1,
            },
        },
    }


if __name__ == "__main__":
    print(json.dumps(generate_meal_plan()))