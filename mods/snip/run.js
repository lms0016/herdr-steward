// exec rejects when the program cannot start or times out; snip needs a
// result it can always judge, so a rejection becomes a failed result.
export async function runSafe(execFn, command, args, options) {
  try {
    return await execFn(command, args, options);
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
  }
}
