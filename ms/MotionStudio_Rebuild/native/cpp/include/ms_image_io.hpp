#pragma once
/**
 * Still-image file I/O for CPU image buffers (PNG, JPEG, BMP, TGA, ... read;
 * PNG write). Backed by the public-domain stb_image / stb_image_write headers
 * in third_party/, so the same code runs on Android and on the desktop.
 */
#include "ms_error.hpp"
#include "ms_image.hpp"
#include <string>

namespace ms {

/** Decodes an image file into an RGBA8 sRGB buffer, top row first. */
Error load_image_file(const std::string& path, ImageBuffer& out);

/** Writes an RGBA8 image buffer to a PNG file (alpha is kept). */
Error save_png_file(const std::string& path, const ImageBuffer& img);

}  // namespace ms
