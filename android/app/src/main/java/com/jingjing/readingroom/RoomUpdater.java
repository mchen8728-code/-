package com.jingjing.readingroom;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "RoomUpdater")
public final class RoomUpdater extends Plugin {
    private static final String CHECK = "com.jingjing.readingroom.CHECK_UPDATE";
    private static final String BASE = "https://jingjing-weread-room.mchen8728.chatgpt.site/room-apk/";
    private static final String API = BASE + "latest.json";
    private static final Pattern TAG = Pattern.compile("android-(\\d+\\.\\d+\\.\\d+)-(\\d{1,8})");
    private static final long LIMIT = 160L * 1024 * 1024;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private Release latest;
    private volatile boolean cancelled;

    private static final class Release {
        String tag, version, digest;
        long build, size;
        int parts;
    }

    @Override protected void handleOnDestroy() {
        cancelled = true;
        io.shutdownNow();
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (CHECK.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
            notifyListeners("shortcut", new JSObject(), true);
        }
    }

    @PluginMethod public void shortcut(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Intent intent = getActivity().getIntent();
            boolean requested = CHECK.equals(intent.getAction());
            if (requested) intent.setAction(Intent.ACTION_MAIN);
            JSObject out = new JSObject();
            out.put("requested", requested);
            call.resolve(out);
        });
    }

    private HttpsURLConnection open(String address) throws IOException {
        URL u = new URL(address);
        for(int n=0;n<6;n++) {
            String h = u.getHost();
            if (!"https".equals(u.getProtocol()) || u.getUserInfo()!=null ||
                    (u.getPort()!=-1 && u.getPort()!=443) ||
                    !h.equals("jingjing-weread-room.mchen8728.chatgpt.site")) throw new IOException();
            HttpsURLConnection c = (HttpsURLConnection) u.openConnection();
            c.setConnectTimeout(14000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent","JingJingReadingRoom-Android");
            c.setRequestProperty("Accept-Encoding","identity");
            try {
                int code = c.getResponseCode();
                if(code==200) return c;
                String redirect = c.getHeaderField("Location");
                if(code<300 || code>=400 || redirect==null) throw new IOException();
                u = new URL(u,redirect);
            } catch(IOException e) {
                c.disconnect();
                throw e;
            }
            c.disconnect();
        }
        throw new IOException();
    }

    private String read(String address, int limit) throws IOException {
        HttpsURLConnection c = open(address);
        try(InputStream in = c.getInputStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] b = new byte[4096];
            int count;
            while((count=in.read(b))!=-1) {
                if(bytes.size()+count>limit) throw new IOException();
                bytes.write(b,0,count);
            }
            return bytes.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    private Release lookup() throws Exception {
        JSONObject info = new JSONObject(read(API, 512 * 1024));
        if (info.optBoolean("draft") || info.optBoolean("prerelease")) throw new IOException();
        Release r = new Release();
        r.tag = info.getString("tag_name");
        Matcher m = TAG.matcher(r.tag);
        if(!m.matches()) throw new IOException();
        r.version = m.group(1);
        r.build = 1000L + Long.parseLong(m.group(2));
        r.digest = info.getString("sha256");
        r.size = info.getLong("size");
        r.parts = info.getInt("parts");
        if(r.size<=0 || r.size>LIMIT || r.parts<1 || r.parts>16 || !r.digest.matches("[a-f0-9]{64}") ||
           !getContext().getPackageName().equals(info.getString("package")) || r.build!=info.getLong("code")) throw new IOException();
        return r;
    }

    private static long version(PackageInfo p) {
        return Build.VERSION.SDK_INT>=28 ? p.getLongVersionCode() : p.versionCode;
    }
    private static Signature[] signers(PackageInfo p) {
        if(Build.VERSION.SDK_INT>=28) return p.signingInfo==null ? null : p.signingInfo.getApkContentsSigners();
        return p.signatures;
    }

    private PackageInfo installed(int flags) throws Exception {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),flags);
    }
    private File directory() { return new File(getContext().getCacheDir(),"room-updates"); }
    private File apk(Release r) { return new File(directory(),r.tag+".apk"); }

    @PluginMethod public void check(PluginCall call) {
        io.execute(()->{
            try {
                Release r = lookup();
                long current = version(installed(0));
                latest = r;
                File[] files = directory().listFiles();
                if(files!=null) for(File f:files) if(current>=r.build || !f.equals(apk(r))) f.delete();
                JSObject out = new JSObject();
                out.put("tag",r.tag);
                out.put("version",r.version);
                out.put("build",r.build);
                out.put("current",current);
                out.put("size",r.size);
                call.resolve(out);
            }catch(Exception e){ call.reject("暂时查不到新版本，请检查网络后重试。"); }
        });
    }

    private void progress(int value) {
        JSObject data = new JSObject();
        data.put("percent",value);
        notifyListeners("progress",data);
    }

    private static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for(byte b:bytes) s.append(Integer.toHexString(256+(b&255)).substring(1));
        return s.toString();
    }

    private void verify(Release r, File file) throws Exception {
        if(!file.isFile() || file.length()!=r.size || r.digest==null) throw new SecurityException();
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] b = new byte[65536];
            int count;
            while((count=in.read(b))!=-1) d.update(b,0,count);
        }
        if(!hex(d.digest()).equals(r.digest)) throw new SecurityException();
        int flags = Build.VERSION.SDK_INT>=28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo here = installed(flags);
        PackageInfo next = getContext().getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),flags);
        if(next==null || !here.packageName.equals(next.packageName) ||
            version(next)!=r.build || version(next)<=version(here) || !r.version.equals(next.versionName)) throw new SecurityException();
        Signature[] a = signers(here), b = signers(next);
        if(a==null || b==null || a.length==0 || a.length!=b.length ||
           !new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b)))) throw new SecurityException();
    }

    @PluginMethod public void cancel(PluginCall call) { cancelled=true; call.resolve(); }

    @PluginMethod public void download(PluginCall call) {
        cancelled=false;
        io.execute(()->{
            Release r=latest;
            File part = new File(directory(),"download.partial.apk");
            try {
                if(r==null || !r.tag.equals(call.getString("tag")) || r.build<=version(installed(0))) throw new SecurityException();
                if(!directory().isDirectory() && !directory().mkdirs()) throw new IOException();
                File target=apk(r);
                if(target.exists()) {
                    try { verify(r,target); if(!cancelled){call.resolve();return;} }
                    catch(Exception invalid){target.delete();}
                }
                if(cancelled)throw new InterruptedIOException();
                try(FileOutputStream out=new FileOutputStream(part)){
                    byte[] buf=new byte[65536];
                    int count,previous=-1;
                    long total=0;
                    for(int n=0;n<r.parts;n++){
                        if(cancelled)throw new InterruptedIOException();
                        HttpsURLConnection c=open(BASE+r.tag+"-"+n+".bin");
                        try(InputStream in=c.getInputStream()){
                            while((count=in.read(buf))!=-1) {
                                if(cancelled || Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
                                total+=count;
                                if(total>r.size) throw new SecurityException();
                                out.write(buf,0,count);
                                int p=(int)(100*total/r.size);
                                if(p!=previous){progress(p);previous=p;}
                            }
                        }finally{c.disconnect();}
                    }
                    if(total!=r.size)throw new IOException();
                }
                verify(r,part);
                if(cancelled)throw new InterruptedIOException();
                if(!part.renameTo(target))throw new IOException();
                call.resolve();
            }catch(SecurityException e){
                call.reject("安装包校验未通过，请保留当前版本，稍后重试。");
            }catch(Exception e){
                call.reject(cancelled?"已取消下载":"下载中断，请检查网络和可用空间后重试。");
            }finally{part.delete();}
        });
    }

    @PluginMethod public void install(PluginCall call) {
        io.execute(()->{
            Release r=latest;
            try {
                if(r==null || !r.tag.equals(call.getString("tag")))throw new SecurityException();
                verify(r,apk(r));
            }catch(Exception e){
                call.reject("安装包已失效或签名不符，请重新检查更新。");
                return;
            }
            getActivity().runOnUiThread(()->{
                try {
                    JSObject out=new JSObject();
                    if(Build.VERSION.SDK_INT>=26 && !getContext().getPackageManager().canRequestPackageInstalls()){
                        out.put("permission",true);
                        if(Boolean.TRUE.equals(call.getBoolean("settings",false))){
                            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:"+getContext().getPackageName())));
                        }
                    }else{
                        Uri uri=FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",apk(r));
                        Intent intent=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive");
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        intent.setClipData(android.content.ClipData.newRawUri("update",uri));
                        getActivity().startActivity(intent);
                        out.put("permission",false);
                    }
                    call.resolve(out);
                }catch(Exception e){call.reject("无法打开系统安装界面，请检查手机的安装权限。");}
            });
        });
    }
}
