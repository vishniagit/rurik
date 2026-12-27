import {afterEach, beforeEach, expect, it} from "vitest";
import {mkdirSync, mkdtempSync, rmdirSync, unlinkSync, utimesSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {portableBuild} from "../../scripts/portable-build.mjs";

let root:string;
const cleanup:(()=>void)[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(),"rurik-slot-"));
  cleanup.push(()=>rmdirSync(root));
});
afterEach(() => { while(cleanup.length) cleanup.pop()?.(); });
function create(name:string, time:number, verified?:string, locked=false) {
  const dir = join(root,name);
  mkdirSync(dir);
  cleanup.push(()=>rmdirSync(dir));
  const put = (file:string, text:string) => {
    const path = join(dir,file);
    writeFileSync(path,text);
    cleanup.push(()=>unlinkSync(path));
  };
  put("BUILD_ID","current");
  put("routes-manifest.json","{}");
  if (verified) put("RURIK_PORTALS_VERIFIED",verified);
  if (locked) put("lock","");
  utimesSync(join(dir,"BUILD_ID"),time,time);
}
it("preserves the regular startup path unless a newer build passed both checks",()=>{
  expect(portableBuild(root)).toBe(".next");
  create(".next-portals",1000);
  create(".next-a",2000);
  expect(portableBuild(root)).toBe(".next-portals");
  create(".next-b",3000,"current");
  expect(portableBuild(root)).toBe(".next-b");
});
it("ignores an obsolete verification and an active build",()=>{
  create(".next-portals",1000);
  create(".next-a",2000,"old");
  create(".next-b",3000,"current",true);
  expect(portableBuild(root)).toBe(".next-portals");
});
it("returns to the regular installer after a newer release",()=>{
  create(".next-a",1000,"current");
  create(".next-portals",2000);
  expect(portableBuild(root)).toBe(".next-portals");
});
