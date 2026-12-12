#include "ms_clip_motion.hpp"
#include "ms_cpu_effects.hpp"
#include <algorithm>

namespace ms {

Error EffectStack::apply(const std::vector<EffectOp>& effects,
                         const ImageBuffer& in, ImageBuffer& out,
                         double clip_local,
                         ImageBuffer* scratch_a,
                         ImageBuffer* scratch_b) {
  const bool has_enabled = std::any_of(effects.begin(), effects.end(),
                                       [](const EffectOp& fx) { return fx.enabled; });
  if (!has_enabled) {
    return out.copy_from(in)
        ? Error::success()
        : Error::make(ErrorCode::OutOfMemory, "effect passthrough");
  }

  // Standalone callers may omit scratch storage. Timeline playback supplies its
  // own buffers so effect stacks never create two new full-size images per frame.
  ImageBuffer local_a, local_b;
  ImageBuffer& a = scratch_a ? *scratch_a : local_a;
  ImageBuffer& b = scratch_b ? *scratch_b : local_b;
  if (&a == &b || &a == &in || &b == &in || &a == &out || &b == &out) {
    return Error::make(ErrorCode::InvalidArgument, "effect scratch buffers must be distinct");
  }

  const ImageBuffer* cur = &in;
  ImageBuffer* dst = &a;
  for (const auto& fx : effects) {
    if (!fx.enabled) continue;
    // An animated parameter is resolved here, per frame: the stored value stays
    // the resting value a slider edits, and the curve only wins while it has
    // keys. With no clip-local time the statics are used unchanged.
    const Error effect_error = [&]() {
      if (clip_local >= 0.0 && fx.has_automation()) {
        const auto params = fx.params_at(clip_local);
        return cpu_effect_apply(fx.id, *cur, *dst, params);
      }
      // Static effects borrow their immutable stored map; do not clone it for
      // every video frame when no parameter has automation.
      return cpu_effect_apply(fx.id, *cur, *dst, fx.params);
    }();
    if (!effect_error.ok() || !dst->valid()) {
      // Failed effects must be passthroughs, never pixels left from a previous
      // frame in a reused scratch image.
      if (!dst->copy_from(*cur))
        return Error::make(ErrorCode::OutOfMemory, "effect passthrough");
    }
    cur = dst;
    dst = (dst == &a) ? &b : &a;
  }
  return out.copy_from(*cur)
      ? Error::success()
      : Error::make(ErrorCode::OutOfMemory, "effect final");
}

} // namespace ms
