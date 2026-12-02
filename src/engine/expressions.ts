export interface ExpressionContext {
  time: number;
  value: number;
  duration: number;
  fps: number;
  frame: number;
  index: number;
}

export interface ExpressionResult {
  ok: boolean;
  value: number;
  error?: string;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < expr.length && expr[i + 1] >= '0' && expr[i + 1] <= '9')) {
      const start = i;
      while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')) {
        i++;
      }
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number "${expr.slice(start, i)}"`);
      }
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (
        i < expr.length &&
        ((expr[i] >= 'a' && expr[i] <= 'z') ||
          (expr[i] >= 'A' && expr[i] <= 'Z') ||
          (expr[i] >= '0' && expr[i] <= '9') ||
          expr[i] === '_')
      ) {
        i++;
      }
      tokens.push({ type: 'ident', value: expr.slice(start, i) });
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  return tokens;
}

// Deterministic hash noise in [-1, 1]
function hashNoise1D(x: number): number {
  const i0 = Math.floor(x);
  const f = x - i0;
  const u = f * f * (3 - 2 * f);
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return h(i0) * (1 - u) + h(i0 + 1) * u;
}

export function evaluateExpression(
  expression: string,
  ctx: ExpressionContext,
): ExpressionResult {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { ok: true, value: ctx.value };
  }

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpr = (): number => parseAddSub();

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '+' ||
             (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '-')) {
        const op = (consume() as { type: 'op'; value: string }).value;
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parsePower();
      while (
        peek()?.type === 'op' &&
        ['*', '/', '%'].includes((peek() as { type: 'op'; value: string }).value)
      ) {
        const op = (consume() as { type: 'op'; value: string }).value;
        const right = parsePower();
        if (op === '*') left *= right;
        else if (op === '/') left = Math.abs(right) < 1e-9 ? 0 : left / right;
        else left = Math.abs(right) < 1e-9 ? 0 : left % right;
      }
      return left;
    };

    const parsePower = (): number => {
      const base = parseUnary();
      if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
        consume();
        const exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (): number => {
      if (peek()?.type === 'op') {
        const op = (peek() as { type: 'op'; value: string }).value;
        if (op === '+' || op === '-') {
          consume();
          const val = parseUnary();
          return op === '-' ? -val : val;
        }
      }
      return parsePrimary();
    };

    const callFn = (name: string, args: number[]): number => {
      const a = args[0] ?? 0;
      const b = args[1] ?? 0;
      const c = args[2] ?? 0;
      switch (name.toLowerCase()) {
        case 'sin':
          return Math.sin(a);
        case 'cos':
          return Math.cos(a);
        case 'tan':
          return Math.tan(a);
        case 'abs':
          return Math.abs(a);
        case 'sqrt':
          return Math.sqrt(Math.max(0, a));
        case 'floor':
          return Math.floor(a);
        case 'ceil':
          return Math.ceil(a);
        case 'round':
          return Math.round(a);
        case 'pow':
          return Math.pow(a, b);
        case 'min':
          return args.length ? Math.min(...args) : 0;
        case 'max':
          return args.length ? Math.max(...args) : 0;
        case 'clamp':
          return Math.min(c, Math.max(b, a));
        case 'lerp':
          return a + (b - a) * Math.min(1, Math.max(0, c));
        case 'linear': {
          const tMin = b;
          const tMax = c;
          const v1 = args[3] ?? 0;
          const v2 = args[4] ?? 1;
          if (Math.abs(tMax - tMin) < 1e-9) return v1;
          const u = Math.min(1, Math.max(0, (a - tMin) / (tMax - tMin)));
          return v1 + (v2 - v1) * u;
        }
        case 'smoothstep': {
          const edge0 = a;
          const edge1 = b;
          const x = c;
          if (Math.abs(edge1 - edge0) < 1e-9) return 0;
          const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
          return t * t * (3 - 2 * t);
        }
        case 'wiggle': {
          const freq = a || 2;
          const amp = args[1] ?? 15;
          return ctx.value + hashNoise1D(ctx.time * freq + ctx.index * 17.3) * amp;
        }
        case 'noise':
          return hashNoise1D(a);
        default:
          throw new Error(`Unknown function "${name}"`);
      }
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');
      if (tok.type === 'num') {
        consume();
        return tok.value;
      }
      if (tok.type === 'paren' && tok.value === '(') {
        consume();
        const val = parseExpr();
        const close = peek();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error('Missing closing ")"');
        }
        consume();
        return val;
      }
      if (tok.type === 'ident') {
        consume();
        const next = peek();
        if (next && next.type === 'paren' && next.value === '(') {
          consume();
          const args: number[] = [];
          if (peek()?.type !== 'paren' || (peek() as { type: 'paren'; value: string }).value !== ')') {
            args.push(parseExpr());
            while (peek()?.type === 'comma') {
              consume();
              args.push(parseExpr());
            }
          }
          const close = peek();
          if (!close || close.type !== 'paren' || close.value !== ')') {
            throw new Error(`Missing ")" in ${tok.value}()`);
          }
          consume();
          return callFn(tok.value, args);
        }
        switch (tok.value) {
          case 'time':
          case 't':
            return ctx.time;
          case 'value':
            return ctx.value;
          case 'duration':
            return ctx.duration;
          case 'fps':
            return ctx.fps;
          case 'frame':
            return ctx.frame;
          case 'index':
            return ctx.index;
          case 'PI':
          case 'pi':
            return Math.PI;
          case 'E':
            return Math.E;
          default:
            throw new Error(`Unknown identifier "${tok.value}"`);
        }
      }
      throw new Error('Invalid expression syntax');
    };

    const result = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Unexpected trailing tokens');
    }
    if (!Number.isFinite(result)) {
      return { ok: false, value: ctx.value, error: 'Expression produced non-finite value' };
    }
    return { ok: true, value: result };
  } catch (err) {
    return {
      ok: false,
      value: ctx.value,
      error: err instanceof Error ? err.message : 'Expression error',
    };
  }
}
