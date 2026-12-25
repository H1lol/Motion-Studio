#pragma once
/**
 * Keyframe expressions: a small arithmetic language the native engine and the
 * Script workspace share.
 *
 * An expression is parsed once (Expression::parse) and then evaluated as often
 * as needed with different inputs (ExprVars), for example every frame to bake
 * a curve into keyframes. Nothing here allocates during eval().
 */
#include <memory>
#include <string>

namespace ms {

/** Inputs an expression can read. */
struct ExprVars {
  double time = 0.0;   // clip-local seconds (the variable "time" / "t")
  double value = 0.0;  // the property's own value (the variable "value" / "v")
  double frame = 0.0;  // time * fps (the variable "frame")
  double fps = 30.0;   // frames per second (the variable "fps")
  double seed = 0.0;   // stable seed for wiggle() (the variable "seed")
};

struct ExprNode;

/**
 * A parsed expression.
 *
 * Numbers (with decimals and an exponent), variables: time, t, value, v,
 * frame, fps, seed, pi, e. Operators: + - * / % ^ (power, right associative),
 * comparisons < <= > >= == !=, logic && || !, and a ternary a ? b : c.
 * Functions: sin, cos, tan, asin, acos, atan, atan2, sqrt, abs, floor, ceil,
 * round, sign, exp, log, pow, min, max, clamp, lerp, ease, smoothstep,
 * linear, pingpong, radians, degrees and wiggle(seed[, freq, amp]).
 */
class Expression {
 public:
  Expression();
  ~Expression();
  Expression(const Expression&);
  Expression& operator=(const Expression&);
  Expression(Expression&&) noexcept;
  Expression& operator=(Expression&&) noexcept;

  /** Parses `source`. Never throws: check valid() and error(). */
  static Expression parse(const std::string& source);

  bool valid() const { return root_ != nullptr; }
  const std::string& error() const { return error_; }

  /** Evaluates the expression. Returns a quiet NaN when the expression is
   *  invalid or a function leaves its domain (for example sqrt(-1)). The
   *  result is not clamped: the caller maps it into the property range. */
  double eval(const ExprVars& vars) const;
  /** Overload for the common case where only `time` matters. */
  double eval(double time) const;

  /** Runs `source` once. False on a parse error or a non-finite result. */
  static bool evaluate(const std::string& source, const ExprVars& vars, double* out,
                       std::string* error = nullptr);

 private:
  std::shared_ptr<const ExprNode> root_;
  std::string error_;
};

}  // namespace ms
