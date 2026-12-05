import { useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";

const RELEASES_API = "https://api.github.com/repos/mchen8728-code/-/releases/latest";
const RELEASE_TAG = /^android-1\.1\.0-(\d+)$/;

type LatestRelease = {
  tag_name?: string;
  html_url?: string;
  assets?: Array<{ name: string; browser_download_url: string }>;
};

export default function NativeUpdatePrompt() {
  const [update, setUpdate] = useState<{ tag: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const { build } = await App.getInfo();
        const response = await fetch(RELEASES_API, {
          headers: { Accept: "application/vnd.github+json" },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return;
        const release = await response.json() as LatestRelease;
        const match = RELEASE_TAG.exec(release.tag_name ?? "");
        if (!match || 1000 + Number(match[1]) <= Number(build)) return;
        if (window.localStorage.getItem("reading-room:dismissed-update") === release.tag_name) return;
        const apk = release.assets?.find((asset) => asset.name.endsWith(".apk"));
        const url = apk?.browser_download_url ?? release.html_url;
        if (active && url?.startsWith("https://github.com/")) {
          setUpdate({ tag: release.tag_name!, url });
        }
      } catch {
        // A network or GitHub failure must not block reading.
      }
    };
    void check();
    const listener = App.addListener("resume", () => { void check(); });
    return () => {
      active = false;
      void listener.then((handle) => handle.remove());
    };
  }, []);

  if (!update) return null;
  return (
    <aside className="native-update-prompt" role="status">
      <span>小屋有新版本啦</span>
      <button type="button" onClick={() => { void Browser.open({ url: update.url }); }}>下载新版 APK</button>
      <button type="button" aria-label="暂不更新" onClick={() => {
        window.localStorage.setItem("reading-room:dismissed-update", update.tag);
        setUpdate(null);
      }}>稍后</button>
    </aside>
  );
}
