#include "ms_image_io.hpp"
#include <cstdio>
#include <cstring>
#include <vector>

#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_ONLY_BMP
#define STBI_ONLY_TGA
#define STBI_ONLY_WEBP
#include "../third_party/stb_image.h"

#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "../third_party/stb_image_write.h"

namespace ms {

Error load_image_file(const std::string& path, ImageBuffer& out) {
  if (path.empty()) return Error::make(ErrorCode::InvalidArgument, "empty image path");
  int w = 0, h = 0, comp = 0;
  stbi_uc* pixels = stbi_load(path.c_str(), &w, &h, &comp, 4);
  if (!pixels) {
    const char* why = stbi_failure_reason();
    return Error::make(ErrorCode::MediaDecodeFailed, "cannot decode image", why ? why : path);
  }
  if (w <= 0 || h <= 0 || !out.allocate(w, h, PixelFormat::RGBA8, ColorSpace::sRGB)) {
    stbi_image_free(pixels);
    return Error::make(ErrorCode::OutOfMemory, "image buffer");
  }
  const size_t row = static_cast<size_t>(w) * 4;
  if (out.stride() == row) {
    std::memcpy(out.data(), pixels, row * static_cast<size_t>(h));
  } else {
    for (int y = 0; y < h; ++y)
      std::memcpy(out.data() + static_cast<size_t>(y) * out.stride(),
                  pixels + static_cast<size_t>(y) * row, row);
  }
  stbi_image_free(pixels);
  return Error::success();
}

Error save_png_file(const std::string& path, const ImageBuffer& img) {
  if (path.empty()) return Error::make(ErrorCode::InvalidArgument, "empty image path");
  if (!img.valid()) return Error::make(ErrorCode::InvalidArgument, "empty image buffer");
  const int w = img.width(), h = img.height();
  if (img.format() != PixelFormat::RGBA8) {
    return Error::make(ErrorCode::NotSupported, "PNG writer needs RGBA8");
  }
  // stb_image_write takes an int stride; guard the extreme case.
  if (img.stride() > static_cast<size_t>(0x7fffffff))
    return Error::make(ErrorCode::OutOfMemory, "image row too wide");
  const int ok = stbi_write_png(path.c_str(), w, h, 4, img.data(),
                                static_cast<int>(img.stride()));
  if (!ok) return Error::make(ErrorCode::FilePermission, "cannot write PNG", path);
  return Error::success();
}

}  // namespace ms
