"use strict";

// PURE RULES for "how long a page cannot answer a tap" while it loads (AVA job 294, t1).
//
// Total blocking time (tbt), the definition Lighthouse uses: a main-thread task longer than 50 ms keeps a
// tap waiting for its length minus 50 ms. Add that up between first contentful paint (there is nothing to
// tap before it) and the end of the measurement. A task that crosses either edge counts only its part
// inside, so a task that starts before FCP and ends after it counts only what follows FCP.
//
// One definition, two callers: tests/test_blocking_time.cjs runs these functions, and
// tools/time-first-screen.cjs puts their .toString() source into the page it serves (pageHelpersSource()),
// so the number a recorded run prints comes from the code the suite tests, not a copy.
//
// A task is { start, duration }, in ms since navigation (a PerformanceLongTaskTiming's startTime/duration).

const LONG_TASK_MS = 50;

// Blocking time in ms between fcp and end; null when either moment is unknown (no reading, never 0).
function totalBlockingTime(tasks, fcp, end) {
  if (typeof fcp !== "number" || typeof end !== "number") return null;
  var sum = 0;
  (tasks || []).forEach(function (task) {
    var from = Math.max(task.start, fcp);
    var to = Math.min(task.start + task.duration, end);
    if (to - from > LONG_TASK_MS) sum += to - from - LONG_TASK_MS;
  });
  return sum;
}

// The longest task's duration in ms (0 for none).
function longestTask(tasks) {
  return (tasks || []).reduce(function (most, task) { return Math.max(most, task.duration); }, 0);
}

// pass when tbt is at most the budget; a missing reading fails, it never passes by default.
function blockingVerdict(reading) {
  var r = reading || {};
  if (typeof r.tbt !== "number" || typeof r.budget !== "number") return { pass: false, verdict: "fail", reason: "no reading" };
  var pass = r.tbt <= r.budget;
  return { pass: pass, verdict: pass ? "pass" : "fail", reason: "tbt " + r.tbt + " ms " + (pass ? "<=" : ">") + " budget " + r.budget + " ms" };
}

// An expression that evaluates, in the page, to { totalBlockingTime, longestTask } built from the sources
// above. An IIFE keeps the names out of the page's globals; LONG_TASK_MS is injected with them.
function pageHelpersSource() {
  var defs = [totalBlockingTime, longestTask].map(function (f) { return "var " + f.name + "=" + f.toString() + ";"; }).join("");
  return "(function(){var LONG_TASK_MS=" + LONG_TASK_MS + ";" + defs + "return {totalBlockingTime:totalBlockingTime,longestTask:longestTask};})()";
}

module.exports = { LONG_TASK_MS, totalBlockingTime, longestTask, blockingVerdict, pageHelpersSource };
