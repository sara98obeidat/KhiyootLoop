import { handleSubmit } from "@/lib/research/service";
import { discoverPost } from "@/lib/research/http";
import { json } from "@/lib/http/request";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return discoverPost(req, "submit", handleSubmit);
}

export function GET() {
  return json({ ok: false, code: "method_not_allowed", message: "Research records cannot be read here." }, 405);
}
