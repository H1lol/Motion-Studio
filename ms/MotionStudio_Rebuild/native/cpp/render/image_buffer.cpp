#include "../include/ms_image.hpp"
#include <algorithm>
#include <cmath>
#include <new>
#include <stdexcept>

namespace ms {

ImageBuffer::ImageBuffer(int w, int h, PixelFormat fmt, ColorSpace cs) {
    allocate(w, h, fmt, cs);
}

bool ImageBuffer::allocate(int w, int h, PixelFormat fmt, ColorSpace cs) {
    if (w <= 0 || h <= 0) return false;
    if (static_cast<uint8_t>(fmt) > static_cast<uint8_t>(PixelFormat::YUV420)) return false;
    if (static_cast<uint8_t>(cs) > static_cast<uint8_t>(ColorSpace::Rec2020)) return false;

    const size_t bpp = static_cast<size_t>(bytes_per_pixel(fmt));
    const size_t width = static_cast<size_t>(w);
    const size_t height = static_cast<size_t>(h);
    constexpr size_t kMaxImageBytes = size_t{512} * 1024 * 1024;

    // Check each multiplication before performing it. A corrupt project or
    // cache header must never wrap the size and trigger an undersized buffer.
    const size_t maxSize = data_.max_size();
    if (width > maxSize / bpp) return false;
    const size_t nextStride = width * bpp;
    if (height > maxSize / nextStride) return false;
    const size_t nextBytes = nextStride * height;
    if (nextBytes == 0 || nextBytes > kMaxImageBytes) return false;

    // Reuse the scratch buffer whenever its capacity is sufficient. The
    // renderer calls allocate() for the same frame size many times per second;
    // swapping a new vector here would turn every clip/frame into heap churn.
    if (nextBytes <= data_.capacity()) {
        // Preserve the original allocate() contract: newly allocated pixels are
        // zeroed, even when the backing storage is reused.
        data_.resize(nextBytes);
        std::fill(data_.begin(), data_.end(), 0);
    } else {
        std::vector<uint8_t> nextData;
        try {
            nextData.assign(nextBytes, 0);
        } catch (const std::bad_alloc&) {
            return false;
        } catch (const std::length_error&) {
            return false;
        }
        data_.swap(nextData);
    }

    width_ = w;
    height_ = h;
    format_ = fmt;
    color_space_ = cs;
    stride_ = nextStride;
    return true;
}

void ImageBuffer::release() {
    // clear() retains vector capacity; release() is the explicit memory drop.
    std::vector<uint8_t>().swap(data_);
    width_ = height_ = 0;
    stride_ = 0;
}

void ImageBuffer::clear(float r, float g, float b, float a) {
    if (!valid() || format_ != PixelFormat::RGBA8) return;
    const auto channel = [](float value) -> uint8_t {
        // NaN survives std::clamp comparisons; never cast it to an integer.
        if (std::isnan(value)) value = 0.f;
        return static_cast<uint8_t>(std::clamp(value, 0.f, 1.f) * 255.f);
    };
    const uint8_t R = channel(r);
    const uint8_t G = channel(g);
    const uint8_t B = channel(b);
    const uint8_t A = channel(a);
    for (size_t i = 0; i < data_.size(); i += 4) {
        data_[i+0] = R;
        data_[i+1] = G;
        data_[i+2] = B;
        data_[i+3] = A;
    }
}

bool ImageBuffer::copy_from(const ImageBuffer& src) {
    if (!src.valid()) return false;
    // Self-copy is already complete. Reallocating here would replace the source
    // pixels with a zeroed buffer before memcpy sees them.
    if (this == &src) return true;
    if (!allocate(src.width_, src.height_, src.format_, src.color_space_)) return false;
    std::memcpy(data_.data(), src.data_.data(), data_.size());
    return true;
}

// -------------------------------------------------------
// Color conversion
// -------------------------------------------------------

namespace color {

void convert_srgb_to_linear(ImageBuffer& img) {
    if (!img.valid() || img.format() != PixelFormat::RGBA8) return;
    uint8_t* p = img.data();
    size_t n = img.size_bytes() / 4;
    for (size_t i = 0; i < n; ++i) {
        float r = p[0] / 255.f;
        float g = p[1] / 255.f;
        float b = p[2] / 255.f;
        p[0] = static_cast<uint8_t>(std::clamp(srgb_to_linear(r), 0.f, 1.f) * 255.f);
        p[1] = static_cast<uint8_t>(std::clamp(srgb_to_linear(g), 0.f, 1.f) * 255.f);
        p[2] = static_cast<uint8_t>(std::clamp(srgb_to_linear(b), 0.f, 1.f) * 255.f);
        p += 4;
    }
}

void convert_linear_to_srgb(ImageBuffer& img) {
    if (!img.valid() || img.format() != PixelFormat::RGBA8) return;
    uint8_t* p = img.data();
    size_t n = img.size_bytes() / 4;
    for (size_t i = 0; i < n; ++i) {
        float r = p[0] / 255.f;
        float g = p[1] / 255.f;
        float b = p[2] / 255.f;
        p[0] = static_cast<uint8_t>(std::clamp(linear_to_srgb(r), 0.f, 1.f) * 255.f);
        p[1] = static_cast<uint8_t>(std::clamp(linear_to_srgb(g), 0.f, 1.f) * 255.f);
        p[2] = static_cast<uint8_t>(std::clamp(linear_to_srgb(b), 0.f, 1.f) * 255.f);
        p += 4;
    }
}

} // namespace color

} // namespace ms
