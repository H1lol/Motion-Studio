#include "ms_expression.hpp"
#include <cctype>
#include <cstdint>
#include <cmath>
#include <cstdlib>
#include <limits>
#include <utility>
#include <vector>

namespace ms {

// One node of the parsed tree. Leaves carry a number or a variable id; calls
// carry a function id and their arguments; everything else carries operands.
struct ExprNode {
  enum Op : uint8_t {
    Num,
    Var,
    Neg,
    Not,
    Add,
    Sub,
    Mul,
    Div,
    Mod,
    Pow,
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
    And,
    Or,
    Cond,
    Call,
  };
  Op op = Num;
  double num = 0.0;
  int var = 0;
  int func = 0;
  std::vector<ExprNode> kid;
};

namespace {

constexpr double kPi = 3.14159265358979323846;
constexpr double kE = 2.71828182845904523536;
constexpr double kTwoPi = 6.28318530717958647692;

enum VarId { VTime = 0, VValue, VFrame, VFps, VSeed, VPi, VE };

bool lookup_var(const std::string& name, int* out) {
  if (name == "time" || name == "t") {
    *out = VTime;
    return true;
  }
  if (name == "value" || name == "v") {
    *out = VValue;
    return true;
  }
  if (name == "frame") {
    *out = VFrame;
    return true;
  }
  if (name == "fps") {
    *out = VFps;
    return true;
  }
  if (name == "seed") {
    *out = VSeed;
    return true;
  }
  if (name == "pi") {
    *out = VPi;
    return true;
  }
  if (name == "e") {
    *out = VE;
    return true;
  }
  return false;
}

enum FuncId {
  FSin = 0,
  FCos,
  FTan,
  FAsin,
  FAcos,
  FAtan,
  FAtan2,
  FSqrt,
  FAbs,
  FFloor,
  FCeil,
  FRound,
  FSign,
  FExp,
  FLog,
  FPow,
  FMin,
  FMax,
  FClamp,
  FLerp,
  FEase,
  FSmoothstep,
  FLinear,
  FPingpong,
  FRadians,
  FDegrees,
  FWiggle,
  FCount,
};

struct FuncDef {
  const char* name;
  int lo, hi;  // accepted argument count
  FuncId id;
};

const FuncDef kFuncs[] = {
    {"sin", 1, 1, FSin},           {"cos", 1, 1, FCos},           {"tan", 1, 1, FTan},
    {"asin", 1, 1, FAsin},         {"acos", 1, 1, FAcos},         {"atan", 1, 1, FAtan},
    {"atan2", 2, 2, FAtan2},       {"sqrt", 1, 1, FSqrt},         {"abs", 1, 1, FAbs},
    {"floor", 1, 1, FFloor},       {"ceil", 1, 1, FCeil},         {"round", 1, 1, FRound},
    {"sign", 1, 1, FSign},         {"exp", 1, 1, FExp},           {"log", 1, 1, FLog},
    {"pow", 2, 2, FPow},           {"min", 2, 8, FMin},           {"max", 2, 8, FMax},
    {"clamp", 3, 3, FClamp},       {"lerp", 3, 3, FLerp},         {"ease", 1, 1, FEase},
    {"smoothstep", 3, 3, FSmoothstep}, {"linear", 3, 3, FLinear}, {"pingpong", 1, 1, FPingpong},
    {"radians", 1, 1, FRadians},   {"degrees", 1, 1, FDegrees},   {"wiggle", 1, 3, FWiggle},
};

bool lookup_func(const std::string& name, FuncId* id, int* lo, int* hi) {
  for (const FuncDef& f : kFuncs) {
    if (name != f.name) continue;
    *id = f.id;
    *lo = f.lo;
    *hi = f.hi;
    return true;
  }
  return false;
}

// Deterministic pseudo-random value in [0, 1) for a seed.
double hash01(double s) {
  const double x = std::sin(s * 12.9898 + 4.1414) * 43758.5453;
  return x - std::floor(x);
}

struct Token {
  enum Kind { End, Number, Ident, Sym } kind = End;
  std::string text;
  double num = 0.0;
};

class Parser {
 public:
  explicit Parser(const std::string& source) : src_(source) { advance(); }

  bool parse(ExprNode* out, std::string* err) {
    ExprNode n;
    if (!ternary(&n, err)) return false;
    if (tok_.kind != Token::End) {
      *err = "unexpected text after the expression: '" + tok_.text + "'";
      return false;
    }
    *out = std::move(n);
    return true;
  }

 private:
  const std::string& src_;
  size_t pos_ = 0;
  Token tok_;
  int depth_ = 0;

  void advance() { tok_ = next(); }

  Token next() {
    Token t;
    const size_t n = src_.size();
    while (pos_ < n && std::isspace(static_cast<unsigned char>(src_[pos_]))) ++pos_;
    if (pos_ >= n) return t;
    const char c = src_[pos_];
    const bool digit = std::isdigit(static_cast<unsigned char>(c)) != 0;
    const bool dot_num = c == '.' && pos_ + 1 < n &&
                         std::isdigit(static_cast<unsigned char>(src_[pos_ + 1])) != 0;
    if (digit || dot_num) {
      const char* begin = src_.c_str() + pos_;
      char* end = nullptr;
      t.num = std::strtod(begin, &end);
      t.kind = Token::Number;
      t.text.assign(begin, static_cast<size_t>(end - begin));
      pos_ += static_cast<size_t>(end - begin);
      return t;
    }
    if (std::isalpha(static_cast<unsigned char>(c)) || c == '_') {
      const size_t start = pos_;
      while (pos_ < n && (std::isalnum(static_cast<unsigned char>(src_[pos_])) || src_[pos_] == '_'))
        ++pos_;
      t.kind = Token::Ident;
      t.text = src_.substr(start, pos_ - start);
      return t;
    }
    static const char* const kTwo[] = {"<=", ">=", "==", "!=", "&&", "||"};
    for (const char* op : kTwo) {
      if (src_.compare(pos_, 2, op) == 0) {
        t.kind = Token::Sym;
        t.text = op;
        pos_ += 2;
        return t;
      }
    }
    t.kind = Token::Sym;
    t.text.assign(1, c);
    ++pos_;
    return t;
  }

  bool is_sym(const char* s) const { return tok_.kind == Token::Sym && tok_.text == s; }
  bool eat(const char* s) {
    if (!is_sym(s)) return false;
    advance();
    return true;
  }

  bool ternary(ExprNode* out, std::string* err) {
    ExprNode cond;
    if (!logic_or(&cond, err)) return false;
    if (!eat("?")) {
      *out = std::move(cond);
      return true;
    }
    ExprNode a, b;
    if (!ternary(&a, err)) return false;
    if (!is_sym(":")) {
      *err = "expected ':' in the ternary expression";
      return false;
    }
    advance();
    if (!ternary(&b, err)) return false;
    ExprNode n;
    n.op = ExprNode::Cond;
    n.kid = {std::move(cond), std::move(a), std::move(b)};
    *out = std::move(n);
    return true;
  }

  bool binary_level(ExprNode* out, std::string* err, int level) {
    // Level 0: ||, 1: &&, 2: comparisons, 3: + -, 4: * / %.
    if (level == 5) return unary(out, err);
    ExprNode left;
    if (!binary_level(&left, err, level + 1)) return false;
    for (;;) {
      ExprNode::Op op;
      bool match = false;
      if (level == 0) {
        match = is_sym("||");
        op = ExprNode::Or;
      } else if (level == 1) {
        match = is_sym("&&");
        op = ExprNode::And;
      } else if (level == 2) {
        if (is_sym("<")) {
          match = true;
          op = ExprNode::Lt;
        } else if (is_sym("<=")) {
          match = true;
          op = ExprNode::Le;
        } else if (is_sym(">")) {
          match = true;
          op = ExprNode::Gt;
        } else if (is_sym(">=")) {
          match = true;
          op = ExprNode::Ge;
        } else if (is_sym("==")) {
          match = true;
          op = ExprNode::Eq;
        } else if (is_sym("!=")) {
          match = true;
          op = ExprNode::Ne;
        } else {
          op = ExprNode::Eq;
        }
      } else if (level == 3) {
        match = is_sym("+") || is_sym("-");
        op = is_sym("-") ? ExprNode::Sub : ExprNode::Add;
      } else {
        match = is_sym("*") || is_sym("/") || is_sym("%");
        if (is_sym("/")) {
          op = ExprNode::Div;
        } else if (is_sym("%")) {
          op = ExprNode::Mod;
        } else {
          op = ExprNode::Mul;
        }
      }
      if (!match) {
        *out = std::move(left);
        return true;
      }
      advance();
      ExprNode right;
      if (!binary_level(&right, err, level + 1)) return false;
      ExprNode n;
      n.op = op;
      n.kid = {std::move(left), std::move(right)};
      left = std::move(n);
    }
  }

  bool logic_or(ExprNode* out, std::string* err) { return binary_level(out, err, 0); }

  bool unary(ExprNode* out, std::string* err) {
    if (eat("-")) {
      ExprNode k;
      if (!unary(&k, err)) return false;
      ExprNode n;
      n.op = ExprNode::Neg;
      n.kid = {std::move(k)};
      *out = std::move(n);
      return true;
    }
    if (eat("+")) return unary(out, err);
    if (eat("!")) {
      ExprNode k;
      if (!unary(&k, err)) return false;
      ExprNode n;
      n.op = ExprNode::Not;
      n.kid = {std::move(k)};
      *out = std::move(n);
      return true;
    }
    return power(out, err);
  }

  bool power(ExprNode* out, std::string* err) {
    ExprNode base;
    if (!primary(&base, err)) return false;
    if (!eat("^")) {
      *out = std::move(base);
      return true;
    }
    // Right associative, and the exponent may carry a sign: 2^-1, 2^3^2.
    ExprNode exponent;
    if (!unary(&exponent, err)) return false;
    ExprNode n;
    n.op = ExprNode::Pow;
    n.kid = {std::move(base), std::move(exponent)};
    *out = std::move(n);
    return true;
  }

  bool primary(ExprNode* out, std::string* err) {
    if (depth_ >= 64) {
      *err = "expression is nested too deeply";
      return false;
    }
    ++depth_;
    const bool ok = primary_inner(out, err);
    --depth_;
    return ok;
  }

  bool primary_inner(ExprNode* out, std::string* err) {
    if (tok_.kind == Token::Number) {
      ExprNode n;
      n.op = ExprNode::Num;
      n.num = tok_.num;
      if (!std::isfinite(n.num)) {
        *err = "number out of range: " + tok_.text;
        return false;
      }
      advance();
      *out = std::move(n);
      return true;
    }
    if (is_sym("(")) {
      advance();
      ExprNode n;
      if (!ternary(&n, err)) return false;
      if (!is_sym(")")) {
        *err = "missing ')'";
        return false;
      }
      advance();
      *out = std::move(n);
      return true;
    }
    if (tok_.kind == Token::Ident) {
      const std::string name = tok_.text;
      advance();
      if (is_sym("(")) {
        advance();
        FuncId fid = FSin;
        int lo = 0, hi = 0;
        if (!lookup_func(name, &fid, &lo, &hi)) {
          *err = "unknown function: " + name;
          return false;
        }
        ExprNode n;
        n.op = ExprNode::Call;
        n.func = static_cast<int>(fid);
        if (!is_sym(")")) {
          for (;;) {
            ExprNode arg;
            if (!ternary(&arg, err)) return false;
            n.kid.push_back(std::move(arg));
            if (eat(",")) continue;
            break;
          }
        }
        if (!is_sym(")")) {
          *err = "missing ')' after the arguments of " + name;
          return false;
        }
        advance();
        const int argc = static_cast<int>(n.kid.size());
        if (argc < lo || argc > hi) {
          *err = "wrong number of arguments for " + name;
          return false;
        }
        *out = std::move(n);
        return true;
      }
      int var = 0;
      if (!lookup_var(name, &var)) {
        *err = "unknown name: " + name;
        return false;
      }
      ExprNode n;
      n.op = ExprNode::Var;
      n.var = var;
      *out = std::move(n);
      return true;
    }
    if (tok_.kind == Token::End) {
      *err = "the expression ends too early";
    } else {
      *err = "unexpected '" + tok_.text + "'";
    }
    return false;
  }
};

double smooth01(double x) {
  const double t = x < 0.0 ? 0.0 : (x > 1.0 ? 1.0 : x);
  return t * t * (3.0 - 2.0 * t);
}

double eval_node_forward(const ExprNode& n, const ExprVars& v);

double call_func(const ExprNode& n, const ExprVars& v) {
  const double a = eval_node_forward(n.kid[0], v);
  switch (static_cast<FuncId>(n.func)) {
    case FSin:
      return std::sin(a);
    case FCos:
      return std::cos(a);
    case FTan:
      return std::tan(a);
    case FAsin:
      return std::asin(a);
    case FAcos:
      return std::acos(a);
    case FAtan:
      return std::atan(a);
    case FAtan2:
      return std::atan2(a, eval_node_forward(n.kid[1], v));
    case FSqrt:
      return std::sqrt(a);
    case FAbs:
      return std::fabs(a);
    case FFloor:
      return std::floor(a);
    case FCeil:
      return std::ceil(a);
    case FRound:
      return std::round(a);
    case FSign:
      return a > 0.0 ? 1.0 : (a < 0.0 ? -1.0 : 0.0);
    case FExp:
      return std::exp(a);
    case FLog:
      return std::log(a);
    case FPow:
      return std::pow(a, eval_node_forward(n.kid[1], v));
    case FMin: {
      double m = a;
      for (size_t i = 1; i < n.kid.size(); ++i) m = std::fmin(m, eval_node_forward(n.kid[i], v));
      return m;
    }
    case FMax: {
      double m = a;
      for (size_t i = 1; i < n.kid.size(); ++i) m = std::fmax(m, eval_node_forward(n.kid[i], v));
      return m;
    }
    case FClamp: {
      const double lo = eval_node_forward(n.kid[1], v);
      const double hi = eval_node_forward(n.kid[2], v);
      const double top = std::fmax(lo, hi);
      return std::fmin(std::fmax(a, std::fmin(lo, hi)), top);
    }
    case FLerp:
    case FLinear: {
      const double b = eval_node_forward(n.kid[1], v);
      const double t = eval_node_forward(n.kid[2], v);
      return a + (b - a) * t;
    }
    case FEase:
      return smooth01(a);
    case FSmoothstep: {
      const double b = eval_node_forward(n.kid[1], v);
      const double x = eval_node_forward(n.kid[2], v);
      const double span = b - a;
      if (std::fabs(span) < 1e-12) return x < a ? 0.0 : 1.0;
      return smooth01((x - a) / span);
    }
    case FPingpong: {
      const double m = std::fmod(std::fabs(a), 2.0);
      return m <= 1.0 ? m : 2.0 - m;
    }
    case FRadians:
      return a * kPi / 180.0;
    case FDegrees:
      return a * 180.0 / kPi;
    case FWiggle: {
      // wiggle(seed[, freq, amp]): smooth, deterministic drift from three sine
      // octaves with seed-derived phases. freq is in cycles per second and
      // defaults to 3; amp defaults to 1.
      const double seed = a;
      const double freq = n.kid.size() > 1 ? eval_node_forward(n.kid[1], v) : 3.0;
      const double amp = n.kid.size() > 2 ? eval_node_forward(n.kid[2], v) : 1.0;
      const double t = v.time * freq;
      const double p0 = hash01(seed) * kTwoPi;
      const double p1 = hash01(seed + 1.7) * kTwoPi;
      const double p2 = hash01(seed + 3.1) * kTwoPi;
      const double w = 0.6 * std::sin(kTwoPi * t + p0) + 0.3 * std::sin(kTwoPi * t * 2.3 + p1) +
                       0.1 * std::sin(kTwoPi * t * 4.1 + p2);
      return w * amp;
    }
    default:
      return std::numeric_limits<double>::quiet_NaN();
  }
}

double eval_node_forward(const ExprNode& n, const ExprVars& v) {
  switch (n.op) {
    case ExprNode::Num:
      return n.num;
    case ExprNode::Var:
      switch (n.var) {
        case VTime:
          return v.time;
        case VValue:
          return v.value;
        case VFrame:
          return v.frame;
        case VFps:
          return v.fps;
        case VSeed:
          return v.seed;
        case VPi:
          return kPi;
        default:
          return kE;
      }
    case ExprNode::Neg:
      return -eval_node_forward(n.kid[0], v);
    case ExprNode::Not:
      return eval_node_forward(n.kid[0], v) == 0.0 ? 1.0 : 0.0;
    case ExprNode::Add:
      return eval_node_forward(n.kid[0], v) + eval_node_forward(n.kid[1], v);
    case ExprNode::Sub:
      return eval_node_forward(n.kid[0], v) - eval_node_forward(n.kid[1], v);
    case ExprNode::Mul:
      return eval_node_forward(n.kid[0], v) * eval_node_forward(n.kid[1], v);
    case ExprNode::Div:
      return eval_node_forward(n.kid[0], v) / eval_node_forward(n.kid[1], v);
    case ExprNode::Mod:
      return std::fmod(eval_node_forward(n.kid[0], v), eval_node_forward(n.kid[1], v));
    case ExprNode::Pow:
      return std::pow(eval_node_forward(n.kid[0], v), eval_node_forward(n.kid[1], v));
    case ExprNode::Lt:
      return eval_node_forward(n.kid[0], v) < eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::Le:
      return eval_node_forward(n.kid[0], v) <= eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::Gt:
      return eval_node_forward(n.kid[0], v) > eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::Ge:
      return eval_node_forward(n.kid[0], v) >= eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::Eq:
      return eval_node_forward(n.kid[0], v) == eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::Ne:
      return eval_node_forward(n.kid[0], v) != eval_node_forward(n.kid[1], v) ? 1.0 : 0.0;
    case ExprNode::And:
      return eval_node_forward(n.kid[0], v) != 0.0 && eval_node_forward(n.kid[1], v) != 0.0 ? 1.0
                                                                                              : 0.0;
    case ExprNode::Or:
      return eval_node_forward(n.kid[0], v) != 0.0 || eval_node_forward(n.kid[1], v) != 0.0 ? 1.0
                                                                                             : 0.0;
    case ExprNode::Cond:
      return eval_node_forward(n.kid[0], v) != 0.0 ? eval_node_forward(n.kid[1], v)
                                                   : eval_node_forward(n.kid[2], v);
    case ExprNode::Call:
      return call_func(n, v);
  }
  return std::numeric_limits<double>::quiet_NaN();
}

}  // namespace

Expression::Expression() = default;
Expression::~Expression() = default;
Expression::Expression(const Expression&) = default;
Expression& Expression::operator=(const Expression&) = default;
Expression::Expression(Expression&&) noexcept = default;
Expression& Expression::operator=(Expression&&) noexcept = default;

Expression Expression::parse(const std::string& source) {
  Expression e;
  const size_t first = source.find_first_not_of(" \t\r\n");
  if (first == std::string::npos) {
    e.error_ = "the expression is empty";
    return e;
  }
  Parser p(source);
  ExprNode root;
  std::string err;
  if (!p.parse(&root, &err)) {
    e.error_ = err.empty() ? "the expression could not be parsed" : err;
    return e;
  }
  e.root_ = std::make_shared<ExprNode>(std::move(root));
  return e;
}

double Expression::eval(const ExprVars& vars) const {
  if (!root_) return std::numeric_limits<double>::quiet_NaN();
  return eval_node_forward(*root_, vars);
}

double Expression::eval(double time) const {
  ExprVars v;
  v.time = time;
  v.frame = time * v.fps;
  return eval(v);
}

bool Expression::evaluate(const std::string& source, const ExprVars& vars, double* out,
                          std::string* error) {
  const Expression e = parse(source);
  if (!e.valid()) {
    if (error) *error = e.error();
    return false;
  }
  const double v = e.eval(vars);
  if (!std::isfinite(v)) {
    if (error) *error = "the expression gave no finite number";
    return false;
  }
  if (out) *out = v;
  return true;
}

}  // namespace ms
