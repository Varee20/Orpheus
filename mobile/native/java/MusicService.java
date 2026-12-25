package com.orpheus.player;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.MediaMetadataRetriever;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;

/**
 * Registers Orpheus with Android as a music player (media session + media notification) and keeps it
 * alive with the screen off. The sound is still played by the web app: button presses are sent back to it.
 */
public class MusicService extends Service {
    interface Controls { void on(String action, double seconds); }

    static final String CHANNEL = "orpheus-playback";
    static final int NOTIF_ID = 4242;
    static MusicService instance;
    static Controls controls;

    private MediaSession session;
    private String artPath;
    private Bitmap art;

    private static void send(String action, double seconds) {
        if (controls != null) controls.on(action, seconds);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "Music playback", NotificationManager.IMPORTANCE_LOW));
        }
        session = new MediaSession(this, "Orpheus");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play", 0); }
            @Override public void onPause() { send("pause", 0); }
            @Override public void onSkipToNext() { send("next", 0); }
            @Override public void onSkipToPrevious() { send("prev", 0); }
            @Override public void onSeekTo(long ms) { send("seek", ms / 1000.0); }
            @Override public void onCustomAction(String action, android.os.Bundle extras) { send(action, 0); }
        });
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) send(intent.getAction(), 0); // notification button
        else if (intent != null) show(intent);
        return START_NOT_STICKY;
    }

    private Bitmap cover(String path) {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(path);
            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(pic, 0, pic.length, o);
                o.inSampleSize = Math.max(1, Math.max(o.outWidth, o.outHeight) / 512);
                o.inJustDecodeBounds = false;
                return BitmapFactory.decodeByteArray(pic, 0, pic.length, o);
            }
        } catch (Exception ignored) {
        } finally {
            try { mmr.release(); } catch (Exception ignored) { }
        }
        return BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
    }

    private PendingIntent button(String action) {
        Intent i = new Intent(this, MusicService.class).setAction(action);
        return PendingIntent.getService(this, action.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification.Action action(int icon, String label, String action) {
        return new Notification.Action.Builder(icon, label, button(action)).build();
    }

    void show(Intent data) {
        String title = data.getStringExtra("title");
        String artist = data.getStringExtra("artist");
        String path = data.getStringExtra("path");
        boolean playing = data.getBooleanExtra("playing", false);
        boolean shuffle = data.getBooleanExtra("shuffle", false);
        long duration = (long) (data.getDoubleExtra("duration", 0) * 1000);
        long position = (long) (data.getDoubleExtra("position", 0) * 1000);
        if (path != null && !path.equals(artPath)) { artPath = path; art = cover(path); }
        int shuffleIcon = shuffle ? R.drawable.orpheus_shuffle_on : R.drawable.orpheus_shuffle;

        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
            .build());
        // Android 13+ draws its buttons from this state
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position, playing ? 1f : 0f)
            .addCustomAction("shuffle", shuffle ? "Shuffle on" : "Shuffle off", shuffleIcon)
            .addCustomAction("close", "Close", android.R.drawable.ic_menu_close_clear_cancel)
            .build());

        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        // older Android versions use these buttons instead
        b.setContentTitle(title)
            .setContentText(artist)
            .setLargeIcon(art)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(playing)
            .addAction(action(shuffleIcon, "Shuffle", "shuffle"))
            .addAction(action(android.R.drawable.ic_media_previous, "Previous", "prev"))
            .addAction(playing ? action(android.R.drawable.ic_media_pause, "Pause", "pause") : action(android.R.drawable.ic_media_play, "Play", "play"))
            .addAction(action(android.R.drawable.ic_media_next, "Next", "next"))
            .addAction(action(android.R.drawable.ic_menu_close_clear_cancel, "Close", "close"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(1, 2, 3));

        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIF_ID, b.build());
    }

    @Override
    public void onTaskRemoved(Intent root) { stopSelf(); }

    @Override
    public void onDestroy() {
        instance = null;
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
