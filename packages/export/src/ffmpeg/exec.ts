import { pipeline, type Readable } from 'node:stream';
import { spawn } from 'node:child_process';

export interface ProcessResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Invoke an external binary with argv arrays only (never shell concatenation).
 */
export function runBinary(
  bin: string,
  args: readonly string[],
  options?: { readonly input?: Readable; readonly timeoutMs?: number; readonly signal?: AbortSignal },
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: [options?.input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      shell: false,
      signal: options?.signal,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;

    const timer =
      options?.timeoutMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
          }, options.timeoutMs)
        : undefined;

    if (options?.input && child.stdin) {
      pipeline(options.input, child.stdin, (error) => {
        if (error && child.exitCode === null) child.kill('SIGTERM');
      });
    }
    child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      if (timer !== undefined) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer !== undefined) clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`${bin} timed out after ${options?.timeoutMs}ms`));
        return;
      }
      resolve({
        code: code ?? -1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });
  });
}
