#include "../include/ms_project.hpp"
#include "../include/ms_cache_proxy.hpp"
#include "../include/ms_autosave.hpp"
#include "../include/ms_effect_presets.hpp"
#include "../include/ms_performance.hpp"
#include "../include/ms_audio.hpp"
#include "../include/ms_gpu.hpp"
#include <iostream>
#include <filesystem>
#include <fstream>
#include <cstdint>
#include <limits>
#include <cmath>
using namespace ms;
namespace fs=std::filesystem;
#define CHECK(x,m) do{if(!(x)){std::cerr<<"FAIL: "<<m<<"\n";return 1;}else std::cout<<"ok: "<<m<<"\n";}while(0)
int main(){
  const fs::path root="/tmp/ms_11_16"; fs::remove_all(root); fs::create_directories(root);
  ProjectSession p; CHECK(p.new_project("Test",640,360,30).ok(),"project create");
  auto tr=p.add_track("Extra",(int)TrackType::Video); ClipInfo c; c.name="C"; c.start=2;c.duration=3;c.gain=.7f;c.pan=.2f; auto clip=p.add_clip(tr,c); CHECK(clip!=0,"clip add");
  auto json=p.to_json(); ProjectSession q; CHECK(q.load_from_json(json).ok(),"project load"); // A project now starts with one picture track, so the saved document has
  // that lane plus the one added here: both must survive the round trip.
  CHECK(q.tracks().size()>=2,"tracks preserved"); CHECK(q.find_track(tr)!=nullptr && q.find_track(tr)->clips.size()==1,"clip track preserved");
  CHECK(q.move_clip(tr,clip,4),"edit"); CHECK(q.undo(),"undo"); CHECK(q.find_clip(tr,clip)->start==2,"undo state"); CHECK(q.redo(),"redo"); CHECK(q.find_clip(tr,clip)->start==4,"redo state");
  const auto save=(root/"project.msproj").string(); CHECK(q.save_to_file(save).ok(),"atomic save"); CHECK(fs::exists(save),"save exists"); ProjectSession r; CHECK(r.load_from_file(save).ok(),"file load"); CHECK(r.find_clip(tr,clip)!=nullptr,"file clip preserved");
  AutosaveController a(&r); a.set_path((root/"autosave.msproj").string()); a.set_interval(1); r.mark_dirty(); CHECK(a.force().ok(),"autosave"); CHECK(fs::exists(root/"autosave.msproj"),"autosave exists");
  ImageBuffer img(8,8); img.clear(1,0,0,1); DiskFrameCache dc((root/"frames").string()); CHECK(dc.put("frame:1",img).ok(),"disk cache put"); ImageBuffer out; CHECK(dc.get("frame:1",out)&&out.width()==8,"disk cache get"); CHECK(dc.bytes()>0,"disk cache bytes");
  ImageBuffer guarded(2,2); guarded.clear(0,1,0,1);
  const uint8_t* reusablePixels = guarded.data();
  CHECK(guarded.allocate(2,2,PixelFormat::RGBA8),"same-size allocation succeeds");
  CHECK(guarded.data() == reusablePixels,"same-size allocation reuses pixel storage");
  CHECK(guarded.data()[1] == 0,"reused allocation preserves zero-initialized contract");
  guarded.clear(std::numeric_limits<float>::quiet_NaN(),
                std::numeric_limits<float>::infinity(),
                -std::numeric_limits<float>::infinity(),
                std::numeric_limits<float>::quiet_NaN());
  CHECK(guarded.data()[0] == 0 && guarded.data()[1] == 255 &&
        guarded.data()[2] == 0 && guarded.data()[3] == 0,
        "non-finite image clear values are sanitized");
  FrameCache boundedFrames(8, 32);
  ImageBuffer cacheFrame(2,2);
  cacheFrame.clear(1,0,0,1);
  boundedFrames.put({1,0}, cacheFrame);
  boundedFrames.put({2,0}, cacheFrame);
  CHECK(boundedFrames.size() == 2 && boundedFrames.bytes() == 32,
        "frame cache accounts for pixel bytes");
  boundedFrames.get({1,0}, out);
  boundedFrames.put({3,0}, cacheFrame);
  CHECK(boundedFrames.size() == 2 && boundedFrames.bytes() == 32,
        "frame cache evicts least-recently-used frame at byte limit");
  ImageBuffer overBudget(3,3);
  boundedFrames.put({4,0}, overBudget);
  CHECK(!boundedFrames.get({4,0}, out),
        "frame cache skips a single frame larger than its byte budget");
  CHECK(!guarded.allocate(100000,100000,PixelFormat::RGBA8),"oversized image allocation rejected");
  CHECK(guarded.valid() && guarded.width()==2,"failed allocation preserves prior image");
  CHECK(!guarded.allocate(8,8,static_cast<PixelFormat>(255)),"invalid pixel format rejected");
  const uint8_t beforeSelfCopy = guarded.data()[1];
  CHECK(guarded.copy_from(guarded),"image buffer self-copy succeeds");
  CHECK(guarded.data()[1] == beforeSelfCopy,"image buffer self-copy preserves pixels");
  DiskFrameCache corruptCache((root/"corrupt_frames").string());
  CHECK(corruptCache.put("bad",img).ok(),"prepare corrupt cache entry");
  fs::path corruptPath;
  for (const auto& entry : fs::directory_iterator(root/"corrupt_frames")) corruptPath = entry.path();
  {
    std::ofstream bad(corruptPath, std::ios::binary | std::ios::trunc);
    const uint32_t w=0xffffffffu, h=0xffffffffu, fmt=0, cs=0, bytes=4;
    bad.write("MSFC",4);
    bad.write(reinterpret_cast<const char*>(&w),4);
    bad.write(reinterpret_cast<const char*>(&h),4);
    bad.write(reinterpret_cast<const char*>(&fmt),4);
    bad.write(reinterpret_cast<const char*>(&cs),4);
    bad.write(reinterpret_cast<const char*>(&bytes),4);
  }
  ImageBuffer rejected;
  CHECK(!corruptCache.get("bad",rejected),"corrupt cache dimensions rejected before allocation");
  CHECK(!rejected.valid(),"corrupt cache leaves output empty");
  const fs::path cacheRootFile = root/"cache_root_file";
  { std::ofstream marker(cacheRootFile); marker << "not a directory"; }
  DiskFrameCache invalidRoot(cacheRootFile.string());
  CHECK(!invalidRoot.put("frame",img).ok(),"cache write reports invalid root without throwing");
  ProxyManager pm((root/"proxy").string()); CHECK(!pm.has_proxy("/no/such/media.mp4"),"proxy miss");
  ProxySpec unsafeProxy; unsafeProxy.codec = "libx264;touch /tmp/ms_proxy_injected";
  const auto rejectedProxy = pm.build_proxy("/no/such/media.mp4", unsafeProxy);
  CHECK(rejectedProxy.code == ErrorCode::InvalidArgument,"proxy codec rejects shell metacharacters");
  const fs::path injectionMarker = root/"proxy_command_injection";
  const fs::path trickyMedia = root/("$(touch "+injectionMarker.string()+").mp4");
  { std::ofstream media(trickyMedia); media << "not a real video"; }
  const auto pathResult = pm.build_proxy(trickyMedia.string(), ProxySpec{});
  CHECK(!fs::exists(injectionMarker),"proxy media paths are shell quoted");
  auto lib=EffectPresetLibrary::builtins(); CHECK(lib.find("soft_glow")!=nullptr,"preset library"); CHECK(lib.search("glow").size()==1,"preset search"); CHECK(lib.save((root/"presets.json").string()),"preset save");
  PerformanceMonitor perf; perf.set_backend("mobile-gpu"); perf.begin_frame(); perf.end_frame(true); CHECK(perf.stats().rendered==1 && perf.stats().cache_hits==1,"perf monitor"); RenderBudget budget(30); CHECK(budget.preview_scale(50)<=67,"adaptive preview scale");
  AudioMixer mix; auto at=mix.add_track("Audio"); AudioClip ac; ac.duration=1; mix.add_clip(at,ac); AudioBuffer buf; CHECK(mix.mix(0,0.1,buf).ok()&&buf.samples.size()>0,"audio mixer");
  std::cout<<"11-16 PASSED\n"; return 0;
}
