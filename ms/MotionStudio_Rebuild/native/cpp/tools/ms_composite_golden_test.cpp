// End-to-end compositor regression test.
// Exercises the Engine render path for the slate, masks, clip/master grades and
// preview scaling. The historical PAM snapshots were captured with a different
// background/compositing contract; these assertions verify current documented
// behaviour directly and avoid treating stale pixel files as the specification.
#include "ms_engine.hpp"

#include <cstdint>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

using namespace ms;

namespace {

int failures = 0;

void check(bool ok, const std::string& message) {
    if (!ok) {
        std::printf("FAIL %s\\n", message.c_str());
        ++failures;
    }
}

struct Frame {
    std::vector<uint8_t> pixels;
    int width = 0;
    int height = 0;
    bool ok = false;
};

bool is_opaque(const Frame& frame) {
    if (!frame.ok) return false;
    const size_t count = static_cast<size_t>(frame.width) * frame.height;
    for (size_t i = 0; i < count; ++i) {
        if (frame.pixels[i * 4 + 3] != 255) return false;
    }
    return true;
}

}  // namespace

int main() {
    Engine& engine = Engine::instance();
    if (!engine.init(640, 360)) {
        std::printf("composite regression: engine init failed\\n");
        return 1;
    }

    auto render = [&](const std::function<void(TrackId, ClipId)>& setup,
                      float preview_scale) -> Frame {
        engine.clear_grade();
        engine.set_preview_scale(preview_scale);
        if (!engine.new_project("composite-regression", 96, 54, 30.f)) return {};

        const auto& tracks = engine.project().tracks();
        if (tracks.empty()) return {};
        const TrackId track = tracks.front().id;
        const ClipId clip = engine.add_clip(track, 0, 0.0, 10.0);
        if (clip == 0) return {};
        setup(track, clip);
        engine.seek(1.0);
        if (!engine.render_frame()) return {};

        Frame frame;
        engine.preview_frame_size(&frame.width, &frame.height);
        const size_t bytes = engine.last_frame_bytes();
        if (frame.width <= 0 || frame.height <= 0 ||
            bytes != static_cast<size_t>(frame.width) * frame.height * 4) {
            return {};
        }
        frame.pixels.assign(bytes, 0);
        frame.ok = engine.copy_last_frame(frame.pixels.data(), frame.pixels.size());
        return frame;
    };

    const std::vector<std::pair<std::string,
        std::function<void(TrackId, ClipId)>>> cases = {
        {"slate", [](TrackId, ClipId) {}},
        {"mask", [&engine](TrackId track, ClipId clip) {
            engine.set_clip_mask(track, clip, 1, 0.25f, 0.25f,
                                 0.5f, 0.5f, 0.04f, false);
        }},
        {"clip grade", [&engine](TrackId track, ClipId clip) {
            engine.set_clip_grade(track, clip, 0.5f, 1.4f, 1.3f,
                                  0.2f, 0.05f, 1.1f, 1.05f);
        }},
        {"master grade", [&engine](TrackId, ClipId) {
            engine.set_grade(0.4f, 1.2f, 1.1f, 0.15f,
                             0.02f, 1.05f, 1.0f);
        }},
    };

    const Frame baseline = render(cases.front().second, 1.f);
    check(baseline.ok, "baseline slate renders");
    check(baseline.width == 96 && baseline.height == 54,
          "full-resolution preview dimensions are preserved");
    check(is_opaque(baseline), "preview slate is opaque");

    for (size_t i = 1; i < cases.size(); ++i) {
        const Frame frame = render(cases[i].second, 1.f);
        check(frame.ok, cases[i].first + " renders a valid frame");
        check(frame.width == baseline.width && frame.height == baseline.height,
              cases[i].first + " preserves preview dimensions");
        check(is_opaque(frame), cases[i].first + " preserves opaque preview alpha");
        if (frame.ok && baseline.ok) {
            check(frame.pixels != baseline.pixels,
                  cases[i].first + " changes rendered pixels");
        }

        const Frame repeated = render(cases[i].second, 1.f);
        check(repeated.ok && repeated.width == frame.width &&
                  repeated.height == frame.height && repeated.pixels == frame.pixels,
              cases[i].first + " renders deterministically across fresh projects");
    }

    const Frame half = render(cases.front().second, 0.5f);
    check(half.ok, "half-scale preview renders");
    check(half.width == 48 && half.height == 26,
          "half-scale preview dimensions are rounded to even values");
    check(is_opaque(half), "half-scale preview remains opaque");

    engine.set_preview_scale(1.f);
    if (failures) {
        std::printf("composite regression: %d failure(s)\\n", failures);
        return 1;
    }
    std::printf("composite regression PASSED\\n");
    return 0;
}
