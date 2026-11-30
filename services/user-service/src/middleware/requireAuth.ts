import "../firebase";
import { getAuth } from "firebase-admin/auth";
import type { NextFunction, Request, Response } from "express";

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
    {
      return void res.status(401).json({ error: "Invalid or expired token" });
    }
  }
}
