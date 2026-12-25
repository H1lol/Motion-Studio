// Focused checks for the keyframe expression engine (anim/expression.cpp).
#include "ms_expression.hpp"
#include <cmath>
#include <cstdio>
#include <string>

using ms::ExprVars;
using ms::Expression;

static int g_fail = 0;
static int g_ok = 0;

static void check(bool cond, const char* what) {
  if (cond) {
    ++g_ok;
  } else {
    ++g_fail;
    std::printf("  FAIL: %s\n", what);
  }
}

static double ev(const std::string& src, double time = 0.0, double value = 0.0) {
  ExprVars v;
  v.time = time;
  v.value = value;
  v.frame = time * v.fps;
  return Expression::parse(src).eval(v);
}

static bool near(double a, double b, double tol = 1e-9) { return std::fabs(a - b) <= tol; }

static bool rejects(const std::string& src) { return !Expression::parse(src).valid(); }

int main() {
  // Arithmetic, precedence and power.
  check(near(ev("1 + 2 * 3"), 7.0), "multiplication binds before addition");
  check(near(ev("(1 + 2) * 3"), 9.0), "parentheses override precedence");
  check(near(ev("10 - 4 - 3"), 3.0), "subtraction is left associative");
  check(near(ev("24 / 4 / 2"), 3.0), "division is left associative");
  check(near(ev("7 % 4"), 3.0), "modulo works");
  check(near(ev("2 ^ 3 ^ 2"), 512.0), "power is right associative");
  check(near(ev("-2 ^ 2"), -4.0), "unary minus applies after power");
  check(near(ev("2 ^ -1"), 0.5), "a negative exponent parses");
  check(near(ev("--5"), 5.0), "double negation parses");
  check(near(ev("1.5e2 + .5"), 150.5), "decimals and exponent notation parse");

  // Variables.
  ExprVars v;
  v.time = 2.0;
  v.value = 40.0;
  v.fps = 25.0;
  v.frame = 50.0;
  v.seed = 9.0;
  check(near(Expression::parse("time + t").eval(v), 4.0), "time and t both read time");
  check(near(Expression::parse("value * v").eval(v), 1600.0), "value and v both read value");
  check(near(Expression::parse("frame / fps").eval(v), 2.0), "frame and fps read their inputs");
  check(near(Expression::parse("seed").eval(v), 9.0), "seed reads its input");
  check(near(Expression::parse("pi").eval(v), 3.14159265358979, 1e-12), "pi is available");
  check(near(Expression::parse("e").eval(v), 2.71828182845905, 1e-12), "e is available");
  check(near(ev("100 + sin(time * 3) * 10", 0.5), 109.97495, 1e-4),
        "the pulse expression gives the expected scale");

  // Functions.
  check(near(ev("sin(pi / 2)"), 1.0, 1e-12), "sin");
  check(near(ev("cos(0)"), 1.0), "cos");
  check(near(ev("atan2(1, 1)"), 3.14159265358979 / 4.0, 1e-12), "atan2");
  check(near(ev("abs(-3) + sign(-2) + sign(0)"), 2.0), "abs and sign");
  check(near(ev("floor(2.7) + ceil(2.1) + round(2.5)"), 8.0), "floor, ceil and round");
  check(near(ev("min(5, 2, 9, 3)"), 2.0) && near(ev("max(5, 2, 9, 3)"), 9.0), "min and max over lists");
  check(near(ev("clamp(12, 0, 10)"), 10.0) && near(ev("clamp(-4, 0, 10)"), 0.0), "clamp");
  check(near(ev("lerp(10, 20, 0.25)"), 12.5) && near(ev("linear(10, 20, 0.5)"), 15.0), "lerp and linear");
  check(near(ev("ease(0)"), 0.0) && near(ev("ease(0.5)"), 0.5) && near(ev("ease(1)"), 1.0) &&
            near(ev("ease(2)"), 1.0),
        "ease smooths and clamps 0..1");
  check(near(ev("smoothstep(0, 10, 5)"), 0.5) && near(ev("smoothstep(0, 10, -3)"), 0.0),
        "smoothstep");
  check(near(ev("smoothstep(10, 0, 5)"), 0.5), "smoothstep works with a falling edge");
  check(near(ev("pingpong(1.5)"), 0.5) && near(ev("pingpong(2.5)"), 0.5) && near(ev("pingpong(-0.25)"), 0.25),
        "pingpong bounces between 0 and 1");
  check(near(ev("degrees(radians(90))"), 90.0, 1e-9), "radians and degrees round-trip");
  check(near(ev("log(exp(2))"), 2.0, 1e-12) && near(ev("pow(2, 10)"), 1024.0), "log, exp and pow");

  // wiggle is deterministic, zero at its seed's mean, and scales with amp.
  {
    const Expression w = Expression::parse("wiggle(4, 2, 10)");
    const Expression w2 = Expression::parse("wiggle(4, 2, 10)");
    check(w.valid() && near(w.eval(v), w2.eval(v)), "wiggle is deterministic");
    check(std::fabs(w.eval(v)) <= 10.0 + 1e-9, "wiggle stays inside its amplitude");
    check(!near(w.eval(v), Expression::parse("wiggle(5, 2, 10)").eval(v), 1e-4),
          "a different seed gives a different wiggle");
    bool varies = false;
    const double a = w.eval(0.25);
    for (double t = 0.3; t < 1.2; t += 0.1)
      if (!near(w.eval(t), a, 1e-4)) varies = true;
    check(varies, "wiggle moves over time");
  }

  // Comparisons, logic and the ternary.
  check(near(ev("2 < 3"), 1.0) && near(ev("3 <= 3"), 1.0) && near(ev("2 > 3"), 0.0) &&
            near(ev("3 >= 4"), 0.0) && near(ev("2 == 2"), 1.0) && near(ev("2 != 2"), 0.0),
        "comparisons give 1 or 0");
  check(near(ev("1 && 2"), 1.0) && near(ev("0 && 2"), 0.0) && near(ev("0 || 3"), 1.0) &&
            near(ev("!0"), 1.0) && near(ev("!5"), 0.0),
        "logic operators give 1 or 0");
  check(near(ev("time > 1 ? 10 : 20", 0.5), 20.0) && near(ev("time > 1 ? 10 : 20", 2.0), 10.0),
        "ternary picks a branch");
  check(near(ev("0 ? 1 : 0 ? 2 : 3", 0.0), 3.0), "ternary is right associative");

  // Parse errors carry a reason and evaluate to NaN.
  check(rejects(""), "an empty expression is rejected");
  check(rejects("   "), "a blank expression is rejected");
  check(rejects("1 +"), "a trailing operator is rejected");
  check(rejects("(1 + 2"), "a missing ')' is rejected");
  check(rejects("1 + 2)"), "trailing text is rejected");
  check(rejects("foo(2)"), "an unknown function is rejected");
  check(rejects("bar + 1"), "an unknown name is rejected");
  check(rejects("sin()"), "too few arguments is rejected");
  check(rejects("sin(1, 2)"), "too many arguments is rejected");
  check(rejects("1 ? 2"), "a ternary without ':' is rejected");
  check(rejects("2 @ 3"), "an unknown symbol is rejected");
  {
    const Expression bad = Expression::parse("1 +");
    check(!bad.error().empty(), "a parse error carries a message");
    check(std::isnan(bad.eval(0.0)), "an invalid expression evaluates to NaN");
  }
  check(std::isnan(ev("sqrt(-1)")), "a domain error evaluates to NaN");
  check(rejects(std::string(200, '(') + "1" + std::string(200, ')')), "absurd nesting is rejected");

  // One-shot helper.
  {
    double out = 0.0;
    std::string err;
    check(Expression::evaluate("clamp(value + 10, 0, 100)", v, &out, &err) && near(out, 50.0) && err.empty(),
          "evaluate() runs a valid expression");
    check(!Expression::evaluate("1 +", v, &out, &err) && !err.empty(), "evaluate() reports a parse error");
    check(!Expression::evaluate("sqrt(-4)", v, &out, &err) && !err.empty(),
          "evaluate() rejects a non-finite result");
  }

  // Null-safe default: a default-constructed Expression is invalid, not a crash.
  {
    const Expression none;
    check(!none.valid() && std::isnan(none.eval(1.0)), "a default Expression is invalid and safe");
  }

  std::printf("ms_expression_test: %d ok, %d failed\n", g_ok, g_fail);
  if (g_fail == 0) std::printf("ms_expression_test: all checks passed\n");
  return g_fail == 0 ? 0 : 1;
}
