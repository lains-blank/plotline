// AST definitions for Plotline expressions

export type CmpOp = '<' | '>' | '<=' | '>=' | '=';

export type Node =
  | { t: 'num'; v: number }
  | { t: 'id'; name: string }
  | { t: 'op'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'call'; name: string; args: Node[]; base?: Node; prime?: number; power?: Node; paren?: boolean }
  | { t: 'tuple'; items: Node[] }
  | { t: 'list'; items: Node[] }
  | { t: 'range'; start: Node; next?: Node; end: Node }
  | { t: 'comp'; body: Node; vars: { name: string; list: Node }[] }
  | { t: 'index'; a: Node; i: Node }
  | { t: 'member'; a: Node; prop: string }
  | { t: 'cmp'; ops: CmpOp[]; items: Node[] }
  | { t: 'piece'; cases: { cond: Node | null; val: Node | null }[] }
  | { t: 'sum'; kind: 'sum' | 'prod'; v: string; from: Node; to: Node; body: Node }
  | { t: 'int'; v: string; from: Node; to: Node; body: Node }
  | { t: 'deriv'; v: string; body: Node }
  | { t: 'nderiv'; v: string; body: Node; at: Node }
  | { t: 'fact'; a: Node };

/** Top-level statement */
export type Stmt =
  | { kind: 'expr'; e: Node }
  | { kind: 'rel'; ops: CmpOp[]; items: Node[] }
  | { kind: 'reg'; lhs: Node; rhs: Node };

export class MathError extends Error {
  missing?: string[];
  constructor(msg: string, missing?: string[]) {
    super(msg);
    this.missing = missing;
  }
}

export const num = (v: number): Node => ({ t: 'num', v });
export const id = (name: string): Node => ({ t: 'id', name });
export const op = (o: '+' | '-' | '*' | '/' | '^', a: Node, b: Node): Node => ({ t: 'op', op: o, a, b });
export const call = (name: string, ...args: Node[]): Node => ({ t: 'call', name, args });
