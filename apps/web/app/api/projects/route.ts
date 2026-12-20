import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { CreateProjectSchema } from "@testpilot/shared";

const apiBase = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

async function forward(req: NextRequest, method: "GET" | "POST") {
  let body: string | undefined;
  if (method === "POST") {
    let input: unknown;
    try { input = await req.json(); }
    catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
    const parsed = CreateProjectSchema.safeParse(input);
    if (!parsed.success) return NextResponse.json({ error: "Validation failed", details: parsed.error.flatten() }, { status: 400 });
    body = JSON.stringify(parsed.data);
  }
  let token: string | null = null;
  try { token = await (await auth()).getToken(); } catch { /* No session available */ }
  if (!token && process.env.NODE_ENV !== "production") token = "dev_token";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await fetch(`${apiBase}/projects${method === "GET" ? req.nextUrl.search : ""}`, {
      method, headers, body, cache: "no-store",
    });
    const data = await response.json().catch(() => ({ error: "Invalid API response" }));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: "Project service unavailable" }, { status: 502 });
  }
}

export function GET(req: NextRequest) { return forward(req, "GET"); }
export function POST(req: NextRequest) { return forward(req, "POST"); }
