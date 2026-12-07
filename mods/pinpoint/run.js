// exec rejects when the program cannot start or times out; pinpoint needs a
// result it can always report, so a rejection becomes a failed result.
export async function runSafe(execFn, command, args) {
  try {
    return await execFn(command, args);
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
  }
}
