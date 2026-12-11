// tools/_blocking-time.cjs holds the arithmetic behind "how long a page cannot answer a tap" (tbt, the
// Lighthouse definition). tools/time-first-screen.cjs injects the same function sources into the page it
// serves, so these checks cover the number every recorded speed run prints.
const vm = require("vm");
const { LONG_TASK_MS, totalBlockingTime, longestTask, blockingVerdict, pageHelpersSource } = require("../tools/_blocking-time.cjs");

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.error("FAIL: " + msg); } };
const task = (start, duration) => ({ start, duration });
const FCP = 1000, END = 20000;

ok(LONG_TASK_MS === 50, "a long task is one over 50 ms");
ok(totalBlockingTime([task(100, 400), task(600, 120)], FCP, END) === 0, "tasks that end before FCP are ignored");
ok(totalBlockingTime([task(2000, 49)], FCP, END) === 0 && totalBlockingTime([task(2000, 50)], FCP, END) === 0, "49 ms and 50 ms tasks add 0");
ok(totalBlockingTime([task(2000, 120)], FCP, END) === 70, "a 120 ms task adds 70");
ok(totalBlockingTime([task(1500, 120), task(3000, 200), task(4000, 30), task(5000, 51)], FCP, END) === 70 + 150 + 0 + 1, "several tasks add up");
ok(totalBlockingTime([], FCP, END) === 0 && totalBlockingTime(undefined, FCP, END) === 0, "an empty list gives 0");
ok(totalBlockingTime([task(900, 200)], FCP, END) === 50, "a task that crosses FCP counts only its part after FCP (100 ms -> 50)");
ok(totalBlockingTime([task(19900, 300)], FCP, END) === 50, "a task that crosses the end counts only its part before the end");
ok(totalBlockingTime([task(2000, 120)], null, END) === null && totalBlockingTime([task(2000, 120)], FCP, undefined) === null, "no FCP or no end: no reading (null), not 0");

ok(longestTask([task(0, 60), task(2000, 240), task(5000, 90)]) === 240 && longestTask([]) === 0, "longestTask is the longest duration, 0 for none");

ok(blockingVerdict({ tbt: 300, budget: 300 }).pass === true && blockingVerdict({ tbt: 300, budget: 300 }).verdict === "pass", "the verdict passes at exactly the budget");
ok(blockingVerdict({ tbt: 301, budget: 300 }).pass === false && blockingVerdict({ tbt: 301, budget: 300 }).verdict === "fail", "the verdict fails 1 ms over the budget");
ok(blockingVerdict({ tbt: null, budget: 300 }).pass === false && blockingVerdict({}).verdict === "fail", "a missing reading fails, never passes");

// The page runs the injected sources, not a copy: evaluate them as the browser would and compare.
const page = vm.runInNewContext(pageHelpersSource());
const sample = [task(900, 200), task(1500, 120), task(3000, 49), task(4000, 400)];
ok(page.totalBlockingTime(sample, FCP, END) === totalBlockingTime(sample, FCP, END) && page.totalBlockingTime(sample, FCP, END) === 50 + 70 + 350,
  "the injected page helpers give the same tbt as the module");
ok(page.longestTask(sample) === 400 && page.totalBlockingTime([], FCP, END) === 0, "the injected page helpers give the same longest task and empty reading");
ok(!/\brequire\(|module\.exports/.test(pageHelpersSource()), "the injected source is self-contained");

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
