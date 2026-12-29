// A missing React commit can disappear from a median of otherwise healthy samples.
export async function collectSamples({ samples, check, load }) {
  const runs = [];
  for (let sample = 1; sample <= samples; sample += 1) {
    const run = await load(sample);
    runs.push(run);
    if (check && run.firstAppCommit === null) return { runs, missingCommit: true };
  }
  return { runs, missingCommit: false };
}
