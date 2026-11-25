# Benchmarking

Use this when a change claims to be faster, smaller or smoother. The short rules are in
[05-testing-and-verification.md](05-testing-and-verification.md).

## Measure first

Profile the existing behaviour before changing it. Record what was slow and by how much. A
change without a baseline has no result to report.

## Prove the output

A faster run that produces nothing is not an improvement. Every result includes a check on the
output from the same run.

- Read the proof from the engine, not from the code under test. For rendering, read a computed
  style or the drawn box count. Do not use the component's own counters or element bounds.
- State the count and its expected value, for example 600 of 600 frames drawn.
- Treat a count near zero as a failed run.
- When two configurations are compared, their output counts must be equal. Otherwise they did
  different work.

## Same process, balanced order

Machine load changes between launches by more than most optimizations gain. So:

- Run both configurations in one process, with a state reset between them.
- Balance the order. Run A, B, B, A on one pass and B, A, A, B on the next.
- Switch the configuration at runtime. Confirm in the run that produced the numbers that the
  switch took effect.
- A CSS switch must be idempotent. Count drawn boxes with `getClientRects()`, because a
  descendant of a hidden element still reports its own computed `display`.
- Do not use an idle frame rate as a calibration check. Idle frames reach the target on a
  loaded machine too. Record a signal of real work, such as mount time for a fixed scene, and do
  not compare results across a change in that signal.

## Reading a trace

Read every thread in the trace, including the GPU and compositor threads. A total taken from one
thread can hide the task that explains the result.

## Report

State the commands, the number of runs, the order, the output counts for each configuration,
and the measured difference.
