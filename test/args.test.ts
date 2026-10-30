import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseMaxAge } from "../src/args.ts";

describe("--max-age", () => {
  test("no flag uses the config default", () => {
    assert.equal(parseMaxAge([], 30), 30);
    assert.equal(parseMaxAge(["--refresh"], 30), 30);
  });

  test("reads the number after the flag, or after =", () => {
    assert.equal(parseMaxAge(["--max-age", "7"], 30), 7);
    assert.equal(parseMaxAge(["--refresh", "--max-age", "14"], 30), 14);
    assert.equal(parseMaxAge(["--max-age=14"], 30), 14);
  });

  test("bad values stop with a clear message", () => {
    assert.throws(() => parseMaxAge(["--max-age", "abc"], 30), /whole number of days.*"abc"/);
    assert.throws(() => parseMaxAge(["--max-age", "-3"], 30), /whole number of days.*"-3"/);
    assert.throws(() => parseMaxAge(["--max-age", "0"], 30), /1 or more/);
    assert.throws(() => parseMaxAge(["--max-age", "7.5"], 30), /whole number/);
    assert.throws(() => parseMaxAge(["--max-age"], 30), /needs a number of days/);
    assert.throws(() => parseMaxAge(["--max-age", "--refresh"], 30), /needs a number of days/);
    assert.throws(() => parseMaxAge(["--max-age="], 30), /needs a number of days/);
  });
});
