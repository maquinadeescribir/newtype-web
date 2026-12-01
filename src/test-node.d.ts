// Minimal Node typings for test-only filesystem scans (no @types/node dependency, NF-03).
declare module 'node:fs' {
  export function readdirSync(p: string): string[]
  export function readFileSync(p: string, enc: 'utf8'): string
  export function statSync(p: string): { isDirectory(): boolean }
  export function existsSync(p: string): boolean
}
declare module 'node:path' {
  export function join(...p: string[]): string
  export function resolve(...p: string[]): string
}
declare const process: { cwd(): string }
