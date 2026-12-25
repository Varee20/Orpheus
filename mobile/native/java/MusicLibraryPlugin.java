package com.orpheus.player;

import android.Manifest;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Orpheus's phone-side helper. The web app (mobile/src/mobile.js) calls these methods.
 *   permissionStatus / requestAccess  ask Android for permission to read the music on the phone
 *   scan                              lists every audio file on the phone (Android's media library, so internal + SD card)
 *   art                               reads the cover picture embedded in one song
 *   playbackStart / Update / Stop     a small background service, so music keeps playing with the screen off
 */
@CapacitorPlugin(
    name = "MusicLibrary",
    permissions = {
        @Permission(alias = "audio", strings = { "android.permission.READ_MEDIA_AUDIO" }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class MusicLibraryPlugin extends Plugin {

    // Android 13+ has its own "music and audio" permission; older versions use the general storage one
    private String readAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    private boolean hasAccess() {
        return getPermissionState(readAlias()) == PermissionState.GRANTED;
    }

    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return s.equals("<unknown>") ? "" : s;
    }

    @PluginMethod
    public void permissionStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", hasAccess());
        call.resolve(r);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        String[] aliases = Build.VERSION.SDK_INT >= 33
            ? new String[] { "audio", "notifications" }
            : new String[] { "storage" };
        requestPermissionForAliases(aliases, call, "accessResult");
    }

    @PermissionCallback
    private void accessResult(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", hasAccess());
        call.resolve(r);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (!hasAccess()) {
            call.reject("Orpheus is not allowed to read music yet.");
            return;
        }
        final long minMs = call.getInt("minSeconds", 10) * 1000L;
        new Thread(() -> {
            Cursor c = null;
            try {
                String[] cols = {
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.DATA,
                    MediaStore.Audio.Media.YEAR,
                    MediaStore.Audio.Media.TRACK,
                    MediaStore.Audio.Media.DATE_ADDED
                };
                // every audio file (music, podcasts, recordings, audiobooks), but not ringtones, alarms or notification sounds
                String sel = MediaStore.Audio.Media.IS_RINGTONE + "=0 AND "
                    + MediaStore.Audio.Media.IS_NOTIFICATION + "=0 AND "
                    + MediaStore.Audio.Media.IS_ALARM + "=0 AND "
                    + MediaStore.Audio.Media.DURATION + ">=?";
                c = getContext().getContentResolver().query(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cols, sel,
                    new String[] { String.valueOf(minMs) },
                    MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC");
                JSArray songs = new JSArray();
                if (c != null) {
                    while (c.moveToNext()) {
                        String path = c.getString(5);
                        if (path == null) continue;
                        JSObject o = new JSObject();
                        o.put("id", c.getLong(0));
                        o.put("title", clean(c.getString(1)));
                        o.put("artist", clean(c.getString(2)));
                        o.put("album", clean(c.getString(3)));
                        o.put("duration", c.getLong(4) / 1000.0);
                        o.put("path", path);
                        o.put("year", c.getInt(6));
                        o.put("track", c.getInt(7) % 1000); // Android stores disc*1000+track
                        o.put("added", c.getLong(8));
                        songs.put(o);
                    }
                }
                JSObject r = new JSObject();
                r.put("songs", songs);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Scan failed: " + e.getMessage());
            } finally {
                if (c != null) c.close();
            }
        }).start();
    }

    @PluginMethod
    public void art(PluginCall call) {
        final String path = call.getString("path");
        new Thread(() -> {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            JSObject r = new JSObject();
            try {
                mmr.setDataSource(path);
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null) {
                    r.put("data", "data:image/jpeg;base64," + Base64.encodeToString(pic, Base64.NO_WRAP));
                }
            } catch (Exception ignored) {
                // no picture: the app shows the Orpheus logo instead
            } finally {
                try { mmr.release(); } catch (Exception ignored) { }
            }
            call.resolve(r);
        }).start();
    }

    // ---- background playback service ----

    @Override
    public void load() {
        // buttons on the notification / lock screen are passed on to the web app
        MusicService.controls = (action, seconds) -> {
            JSObject e = new JSObject();
            e.put("action", action);
            e.put("seconds", seconds);
            notifyListeners("media", e);
        };
    }

    @PluginMethod
    public void playbackState(PluginCall call) {
        try {
            Intent i = new Intent(getContext(), MusicService.class);
            i.putExtra("title", call.getString("title", "Orpheus"));
            i.putExtra("artist", call.getString("artist", ""));
            i.putExtra("path", call.getString("path"));
            i.putExtra("duration", call.getData().optDouble("duration", 0));
            i.putExtra("position", call.getData().optDouble("position", 0));
            i.putExtra("playing", call.getData().optBoolean("playing"));
            i.putExtra("shuffle", call.getData().optBoolean("shuffle"));
            if (MusicService.instance != null) MusicService.instance.show(i);
            else if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i);
            else getContext().startService(i);
        } catch (Exception ignored) {
            // Android refused to start it (app not in front). Music still plays, it just may stop in the background.
        }
        call.resolve();
    }

    @PluginMethod
    public void playbackStop(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), MusicService.class));
        } catch (Exception ignored) { }
        call.resolve();
    }
}
