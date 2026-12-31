import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const source = readFileSync(new URL("./playground.ts", import.meta.url), "utf8");
const section = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert(a >= 0 && b > a, `missing source section: ${start}`);
  return source.slice(a, b);
};
const code = stripTypeScriptTypes(
  section("type Call =", "// ---------- provider loading ----------") +
  section("type Step =", "// ---------- CLI ----------")
);
function fixture(replies) {
  const fetch = async () => {
    assert(replies.length, "unexpected mock request");
    return replies.shift();
  };
  return new Function("fetch", "Response", "AbortSignal", `
    const BASE_URL="https://local.invalid", HEADERS={}, callTimeoutMs=120000;
    ${code}
    return {playground, runChain};
  `)(fetch, Response, AbortSignal);
}
const json = (value, status=200) => new Response(JSON.stringify(value), {status});
const valid = (value, logs="") => json({data:{value:JSON.stringify(value),logs}});
const examples = [
  ["HTTP 200 HTML", () => [new Response("<html>not API</html>")], "FAIL"],
  ["HTTP 200 unknown JSON", () => [json({error:"upstream error"})], "FAIL"],
  ["HTTP 200 missing value", () => [json({data:{logs:"diagnostic"}})], "FAIL"],
  ["HTTP 200 wrong value type", () => [json({data:{value:123,logs:""}})], "FAIL"],
  ["HTTP 502", () => [json({error:"unavailable"},502)], "FAIL"],
  ["valid no-match", () => [valid(null)], "NO_MATCH"],
  ["valid full chain", () => [valid({id:"synthetic"}),valid([{id:"ch1"}]),valid([{url:"https://local.invalid/page"}])], "OK"],
  ["valid empty chapter list", () => [valid({id:"synthetic"}),valid([])], "FAIL"],
  ["valid full chain with wrong-type logs", () => [valid({id:"synthetic"},123),valid([{id:"ch1"}]),valid([{url:"https://local.invalid/page"}])], "OK"],
];
for(const [name, replies, expected] of examples) {
  test(name, async () => {
    const {runChain} = fixture(replies());
    const steps = [];
    const status = await runChain("manga-provider","typescript","",999,false,steps);
    assert.equal(status,expected);
    if(name.startsWith("valid full chain")) {
      assert.deepEqual(steps.map(s=>s.name),["search","findChapters","findChapterPages"]);
    }
  });
}
test("explicit valid empty value is preserved", async () => {
  const {playground}=fixture([json({data:{value:"",logs:""}})]);
  const r=await playground("manga-provider","typescript","","search",{mediaId:999});
  assert.equal(r.ok,true);
  assert.equal(r.value,"");
});
test("explicit ERROR and logs preserved", async () => {
  const {playground}=fixture([json({data:{value:"ERROR: synthetic failure",logs:"diagnostic"}})]);
  const r=await playground("manga-provider","typescript","","search",{mediaId:999});
  assert.equal(r.ok,false);
  assert.equal(r.logs,"diagnostic");
});
