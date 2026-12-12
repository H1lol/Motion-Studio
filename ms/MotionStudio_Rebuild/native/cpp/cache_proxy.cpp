#include "include/ms_cache_proxy.hpp"
#include <fstream>
#include <limits>
#include <sstream>
#include <iomanip>
#include <cstdlib>
#include <cctype>
#include <cstdint>
#include <atomic>

namespace ms {
namespace fs = std::filesystem;

static uint32_t read_u32(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) |
         (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}
static void write_u32(std::ofstream& f, uint32_t v) {
  const char p[4] = {char(v), char(v >> 8), char(v >> 16), char(v >> 24)};
  f.write(p, 4);
}

// Stable across standard-library versions and app restarts (unlike std::hash).
static std::string stable_hash(const std::string& value) {
  uint64_t hash = 14695981039346656037ull;
  for (unsigned char byte : value) {
    hash ^= static_cast<uint64_t>(byte);
    hash *= 1099511628211ull;
  }
  std::ostringstream out;
  out << std::hex << std::setw(16) << std::setfill('0') << hash;
  return out.str();
}

// Quote arbitrary filesystem paths for the POSIX shell used by Android/Linux.
static std::string shell_quote(const std::string& value) {
  std::string quoted;
  quoted.reserve(value.size() + 2);
  quoted.push_back('\'');
  for (char ch : value) {
    if (ch == '\'') quoted += "'\\''";
    else quoted.push_back(ch);
  }
  quoted.push_back('\'');
  return quoted;
}

static bool valid_codec_token(const std::string& codec) {
  if (codec.empty() || !std::isalnum(static_cast<unsigned char>(codec.front()))) return false;
  for (unsigned char ch : codec) {
    if (!std::isalnum(ch) && ch != '_' && ch != '-' && ch != '.' && ch != '+') return false;
  }
  return codec.size() <= 64;
}

ProxyManager::ProxyManager(std::string root) : root_(std::move(root)) {}
void ProxyManager::set_root(const std::string& root) { root_ = root; }
std::string ProxyManager::root() const { return root_; }
std::string ProxyManager::key_for(const std::string& path, const ProxySpec& s) {
  return stable_hash(path + "|" + std::to_string(s.max_width) + "x" +
                     std::to_string(s.max_height) + "|" + s.codec);
}
std::string ProxyManager::proxy_path(const std::string& media_path, const ProxySpec& spec) const {
  fs::path p(root_); p /= key_for(media_path, spec) + ".mp4"; return p.string();
}
bool ProxyManager::has_proxy(const std::string& media_path, const ProxySpec& spec) const { return fs::exists(proxy_path(media_path, spec)); }
Error ProxyManager::build_proxy(const std::string& media_path, const ProxySpec& spec) const {
  if (spec.max_width < 16 || spec.max_width > 16384 ||
      spec.max_height < 16 || spec.max_height > 16384 ||
      spec.video_bitrate_kbps < 100 || spec.video_bitrate_kbps > 100000 ||
      spec.audio_bitrate_kbps < 16 || spec.audio_bitrate_kbps > 10000 ||
      !valid_codec_token(spec.codec)) {
    return Error::make(ErrorCode::InvalidArgument, "invalid proxy settings");
  }

  std::error_code ec;
  if (!fs::exists(media_path, ec) || ec) {
    return Error::make(ErrorCode::FileNotFound, "media not found", media_path);
  }
  fs::create_directories(root_, ec);
  if (ec) return Error::make(ErrorCode::FilePermission, "cannot create proxy directory", ec.message());

  const auto out = proxy_path(media_path, spec);
  std::ostringstream cmd;
  cmd << "ffmpeg -y -nostdin -v error -i " << shell_quote(media_path)
      << " -vf \"scale='min(" << spec.max_width << ",iw)':'min(" << spec.max_height
      << ",ih)':force_original_aspect_ratio=decrease\""
      << " -c:v " << shell_quote(spec.codec) << " -preset veryfast -b:v "
      << spec.video_bitrate_kbps << "k -c:a aac -b:a " << spec.audio_bitrate_kbps
      << "k " << shell_quote(out);

  const int rc = std::system(cmd.str().c_str());
  ec.clear();
  return rc == 0 && fs::exists(out, ec) && !ec
      ? Error::success()
      : Error::make(ErrorCode::MediaDecodeFailed, "proxy generation failed", out);
}
Error ProxyManager::remove_proxy(const std::string& media_path, const ProxySpec& spec) const {
  std::error_code ec; fs::remove(proxy_path(media_path, spec), ec);
  return ec ? Error::make(ErrorCode::ProjectSaveFailed, "proxy removal failed", ec.message()) : Error::success();
}

DiskFrameCache::DiskFrameCache(std::string root) : root_(std::move(root)) {}
void DiskFrameCache::set_root(const std::string& root) { root_ = root; }
std::string DiskFrameCache::root() const { return root_; }
std::string DiskFrameCache::hash_key(const std::string& key) {
  return stable_hash(key);
}
fs::path DiskFrameCache::path_for(const std::string& key) const { return fs::path(root_) / (hash_key(key) + ".msfc"); }
bool DiskFrameCache::get(const std::string& key, ImageBuffer& out) const {
  const auto path = path_for(key);
  std::ifstream f(path, std::ios::binary);
  if (!f) return false;

  char magic[4]{};
  f.read(magic, 4);
  if (!f || std::string(magic, 4) != "MSFC") return false;

  uint8_t header[20]{};
  f.read(reinterpret_cast<char*>(header), sizeof(header));
  if (!f) return false;
  const uint32_t w = read_u32(header);
  const uint32_t h = read_u32(header + 4);
  const uint32_t fmt = read_u32(header + 8);
  const uint32_t cs = read_u32(header + 12);
  const uint32_t bytes = read_u32(header + 16);
  if (w == 0 || h == 0) return false;

  constexpr uint32_t kMaxCacheBytes = 512u * 1024u * 1024u;
  constexpr uint32_t kHeaderBytes = 24;
  if (bytes == 0 || bytes > kMaxCacheBytes) return false;
  if (w > static_cast<uint32_t>(std::numeric_limits<int>::max()) ||
      h > static_cast<uint32_t>(std::numeric_limits<int>::max())) return false;
  if (fmt > static_cast<uint32_t>(PixelFormat::YUV420) ||
      cs > static_cast<uint32_t>(ColorSpace::Rec2020)) return false;

  const size_t bpp = static_cast<size_t>(bytes_per_pixel(static_cast<PixelFormat>(fmt)));
  const size_t width = static_cast<size_t>(w);
  const size_t height = static_cast<size_t>(h);
  if (width > static_cast<size_t>(kMaxCacheBytes) / bpp) return false;
  const size_t rowBytes = width * bpp;
  if (height > static_cast<size_t>(kMaxCacheBytes) / rowBytes) return false;
  const size_t expectedBytes = rowBytes * height;
  if (expectedBytes != bytes) return false;

  // Reject truncated, padded, or otherwise malformed entries before allocating.
  std::error_code sizeError;
  const auto actualSize = fs::file_size(path, sizeError);
  if (sizeError || actualSize != static_cast<std::uintmax_t>(kHeaderBytes) + expectedBytes) return false;

  if (!out.allocate(static_cast<int>(w), static_cast<int>(h),
                    static_cast<PixelFormat>(fmt), static_cast<ColorSpace>(cs))) return false;
  f.read(reinterpret_cast<char*>(out.data()), static_cast<std::streamsize>(bytes));
  if (!f) {
    out.release();
    return false;
  }
  return true;
}
Error DiskFrameCache::put(const std::string& key, const ImageBuffer& image) const {
  if (!image.valid() || image.size_bytes() == 0 ||
      image.size_bytes() > 512u * 1024u * 1024u) {
    return Error::make(ErrorCode::InvalidArgument, "invalid image");
  }

  std::error_code ec;
  fs::create_directories(root_, ec);
  if (ec) return Error::make(ErrorCode::FilePermission, "cannot create cache directory", ec.message());

  const auto path = path_for(key);
  // A unique temporary name prevents concurrent frame writes from truncating
  // each other's in-flight cache entries.
  static std::atomic<uint64_t> tempSequence{0};
  const std::string tmp = path.string() + ".tmp." +
      std::to_string(tempSequence.fetch_add(1, std::memory_order_relaxed));

  std::ofstream f(tmp, std::ios::binary);
  if (!f) return Error::make(ErrorCode::FilePermission, "cannot create cache entry", tmp);

  f.write("MSFC", 4);
  const uint32_t w = static_cast<uint32_t>(image.width());
  const uint32_t h = static_cast<uint32_t>(image.height());
  const uint32_t fmt = static_cast<uint32_t>(image.format());
  const uint32_t cs = static_cast<uint32_t>(image.color_space());
  const uint32_t bytes = static_cast<uint32_t>(image.size_bytes());
  write_u32(f, w);
  write_u32(f, h);
  write_u32(f, fmt);
  write_u32(f, cs);
  write_u32(f, bytes);
  f.write(reinterpret_cast<const char*>(image.data()), static_cast<std::streamsize>(bytes));
  f.flush();
  if (!f) {
    f.close();
    fs::remove(tmp, ec);
    return Error::make(ErrorCode::ProjectSaveFailed, "cache write failed", tmp);
  }
  f.close();
  if (!f) {
    fs::remove(tmp, ec);
    return Error::make(ErrorCode::ProjectSaveFailed, "cache close failed", tmp);
  }

  fs::rename(tmp, path, ec);
  if (ec) {
    fs::remove(tmp, ec);
    return Error::make(ErrorCode::ProjectSaveFailed, "cache commit failed", ec.message());
  }
  return Error::success();
}
bool DiskFrameCache::remove(const std::string& key) const { std::error_code ec; fs::remove(path_for(key),ec); return !ec; }
void DiskFrameCache::clear() const { std::error_code ec; if(fs::exists(root_)) fs::remove_all(root_,ec); }
size_t DiskFrameCache::bytes() const { size_t n=0; std::error_code ec; if(!fs::exists(root_)) return 0; for(auto& e:fs::recursive_directory_iterator(root_,ec)) if(e.is_regular_file()) n += (size_t)e.file_size(); return n; }
} // namespace ms
