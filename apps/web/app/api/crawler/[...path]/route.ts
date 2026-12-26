import { NextRequest, NextResponse } from "next/server";
import { getAuthToken } from "@/lib/auth-server";

const API_BASE_URL =
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000/api/v1";


export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const targetPath = path.join("/");
  const search = req.nextUrl.search;
  const token = await getAuthToken();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  try {
    const res = await fetch(`${API_BASE_URL}/${targetPath}${search}`, {
      headers,
      cache: "no-store",
    });
    if (res.ok && res.headers.get("content-type")?.startsWith("image/")) {
      return new NextResponse(await res.arrayBuffer(), { status: res.status, headers: { "Content-Type": res.headers.get("content-type")!, "Cache-Control": "private, no-store" } });
    }
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Backend service unreachable", details: err.message },
      { status: 502 },
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const targetPath = path.join("/");
  const token = await getAuthToken();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  try {
    const body = await req.json().catch(() => ({}));
    const res = await fetch(`${API_BASE_URL}/${targetPath}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (res.ok && res.headers.get("content-type")?.startsWith("image/")) {
      return new NextResponse(await res.arrayBuffer(), { status: res.status, headers: { "Content-Type": res.headers.get("content-type")!, "Cache-Control": "private, no-store" } });
    }
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Backend service unreachable", details: err.message },
      { status: 502 },
    );
  }
}

