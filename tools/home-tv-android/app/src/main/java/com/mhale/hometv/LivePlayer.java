package com.mhale.hometv;

import android.app.Activity;
import android.view.Gravity;
import android.view.SurfaceView;
import android.view.View;
import android.widget.FrameLayout;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;

import org.json.JSONObject;

/**
 * The app's own player for live TV: Google's Media3 (ExoPlayer) drawing on a surface that sits behind the page.
 *
 * The page stays in charge. It asks for a stream to be played and stopped, and it draws the controls, the channel
 * list and the messages on top; this class only decodes the picture and sound with the TV's own decoders and tells
 * the page what happened (playing, an error, the stream's format).
 */
final class LivePlayer {
    interface Sink { void say(JSONObject event); }

    private final Activity activity;
    private final FrameLayout root;
    private final SurfaceView surface;
    private final Sink sink;
    private ExoPlayer player;
    private String fit = "contain";
    private String decoder = "";
    private int videoW, videoH;
    private float pixelRatio = 1f;
    private boolean active, toldFormat, toldPlaying;
    private int relives;

    LivePlayer(Activity activity, FrameLayout root, Sink sink) {
        this.activity = activity;
        this.root = root;
        this.sink = sink;
        surface = new SurfaceView(activity);
        surface.setVisibility(View.GONE);
        // Behind everything else in the window: the page is drawn over it.
        root.addView(surface, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER));
    }

    boolean active() {
        return active;
    }

    void load(String url, String how) {
        if (how != null && !how.isEmpty()) fit = how;
        if (player == null) {
            player = new ExoPlayer.Builder(activity).build();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true);
            player.setVideoSurfaceView(surface);
            player.addListener(new Player.Listener() {
                @Override public void onPlaybackStateChanged(int state) {
                    if (state == Player.STATE_ENDED) tell("ended", null);
                    else if (state == Player.STATE_READY) relives = 0;
                }

                @Override public void onRenderedFirstFrame() {
                    if (!toldPlaying) { toldPlaying = true; tell("playing", null); }
                    format();
                }

                @Override public void onVideoSizeChanged(VideoSize size) {
                    if (size.width > 0 && size.height > 0) {
                        videoW = size.width; videoH = size.height; pixelRatio = size.pixelWidthHeightRatio > 0 ? size.pixelWidthHeightRatio : 1f;
                        place();
                    }
                }

                @Override public void onPlayerError(PlaybackException e) {
                    // A live stream that ran ahead of us: start again from its live edge, a few times, before giving up.
                    if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW && relives < 3 && player != null) {
                        relives++;
                        player.seekToDefaultPosition();
                        player.prepare();
                        return;
                    }
                    tell("error", e.getErrorCodeName());
                }
            });
            player.addAnalyticsListener(new AnalyticsListener() {
                @Override public void onVideoDecoderInitialized(EventTime eventTime, String decoderName, long initializedTimestampMs, long initializationDurationMs) {
                    decoder = decoderName == null ? "" : decoderName;
                }
            });
        }
        active = true; toldFormat = false; toldPlaying = false; relives = 0; videoW = 0; videoH = 0;
        surface.setVisibility(View.VISIBLE);
        player.setMediaItem(MediaItem.fromUri(url));
        player.prepare();
        player.setPlayWhenReady(true);
    }

    void pause(boolean on) {
        if (player != null && active) player.setPlayWhenReady(!on);
    }

    void fit(String how) {
        if (how == null || how.isEmpty()) return;
        fit = how;
        place();
    }

    void stop() {
        active = false;
        if (player != null) {
            player.stop();
            player.clearMediaItems();
        }
        surface.setVisibility(View.GONE);
    }

    void release() {
        active = false;
        if (player != null) {
            player.release();
            player = null;
        }
    }

    /** Size the picture inside the screen: contain keeps its shape with bars, cover fills and crops, fill stretches. */
    private void place() {
        int w = root.getWidth(), h = root.getHeight();
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) surface.getLayoutParams();
        if (w <= 0 || h <= 0 || videoW <= 0 || videoH <= 0 || "fill".equals(fit)) {
            lp.width = FrameLayout.LayoutParams.MATCH_PARENT; lp.height = FrameLayout.LayoutParams.MATCH_PARENT;
        } else {
            float shape = videoW * pixelRatio / videoH, screen = (float) w / h;
            boolean wider = shape > screen;
            if ("cover".equals(fit)) wider = !wider;
            if (wider) { lp.width = w; lp.height = Math.round(w / shape); }
            else { lp.height = h; lp.width = Math.round(h * shape); }
        }
        lp.gravity = Gravity.CENTER;
        surface.setLayoutParams(lp);
    }

    private void format() {
        if (toldFormat || player == null) return;
        toldFormat = true;
        try {
            JSONObject o = new JSONObject();
            Format v = player.getVideoFormat(), a = player.getAudioFormat();
            if (v != null) {
                o.put("video", (v.sampleMimeType == null ? "" : v.sampleMimeType) + (v.codecs == null ? "" : " " + v.codecs));
                o.put("size", v.width + "x" + v.height);
                o.put("fps", v.frameRate > 0 ? Math.round(v.frameRate * 100) / 100.0 : 0);
                String hdr = "";
                if (v.colorInfo != null) {
                    if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_ST2084) hdr = "HDR10 (PQ)";
                    else if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_HLG) hdr = "HLG";
                }
                o.put("hdr", hdr);
            }
            if (a != null) o.put("audio", (a.sampleMimeType == null ? "" : a.sampleMimeType) + " " + a.channelCount + "ch");
            o.put("decoder", decoder);
            tell("format", o);
        } catch (Exception e) {
            // the page can do without it
        }
    }

    private void tell(String state, Object more) {
        try {
            JSONObject o = more instanceof JSONObject ? (JSONObject) more : new JSONObject();
            o.put("state", state);
            if (more instanceof String) o.put("code", more);
            sink.say(o);
        } catch (Exception e) {
            // nothing to tell it with
        }
    }
}
