import "../firebase";
import { getAuth } from "firebase-admin/auth";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { JWT_SECRET } from "../config";

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return void res.status(401).json({ error: "Missing token" });

  try {
    const decoded = await getAuth().verifyIdToken(token);
    res.locals.userId = decoded.uid;
    return next();
  } catch {
    try {
      const payload = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
      res.locals.userId = String(payload.sub);
      return next();
    } catch {
      return void res.status(401).json({ error: "Invalid or expired token" });
    }
  }
}
