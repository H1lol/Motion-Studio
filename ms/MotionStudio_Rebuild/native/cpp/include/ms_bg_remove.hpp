#pragma once
/**
 * Background removal (cutout) for still images.
 *
 * The subject is kept and the background becomes transparent. The background
 * colour is learnt from the border of the picture (a few clusters, so a
 * gradient or a two-tone wall still works). Only background pixels that are
 * connected to the border are removed, so a subject that happens to share a
 * colour with the wall keeps its inside pixels. A soft edge ramp and a small
 * alpha blur give a clean matte instead of a hard pixel stair.
 *
 * This is a colour/region matte, not a neural network: it works best on a
 * subject against a fairly even background. A busy photo background needs a
 * segmentation model; the interface here can take one later behind the same
 * call.
 */
#include "ms_error.hpp"
#include "ms_image.hpp"

namespace ms {

struct BgRemoveOptions {
  float tolerance = 0.16f;      // colour distance (0..1) up to which a pixel can be background
  float softness = 0.08f;       // width of the soft edge band under the tolerance
  int feather = 2;              // alpha blur radius in pixels (0 = hard edge)
  int clusters = 4;             // background colour clusters learnt from the border
  float border_fraction = 0.06f;  // width of the border band, fraction of the short side
};

/** Removes the background of `in` and writes the cutout to `out` (RGBA8). */
Error remove_background(const ImageBuffer& in, ImageBuffer& out,
                        const BgRemoveOptions& opt = BgRemoveOptions{});

}  // namespace ms
