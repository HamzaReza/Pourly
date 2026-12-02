#!/usr/bin/env bash
# Builds the Pourly promo video (1920x1080, 30 fps, H.264 High + AAC 48 kHz stereo).
#   1. node make-layers.mjs  -> backgrounds, headline overlays, card masks/rims, intro/outro frames
#   2. one intermediate clip per scene: cropped phone capture as a rounded card over the background
#   3. xfade chain intro -> scenes -> end card
#   4. original synthesised music bed + the app's own pour/win sounds, loudnorm to -14 LUFS
# Usage: scripts/promo/build-promo.sh   (run from anywhere)
#   PROMO_RAW  folder with the phone captures pourly_clip1..6.mp4 (default scripts/promo/raw)
#   PROMO_WORK scratch folder for layers and scene clips (default scripts/promo/work)
# raw/ holds the committed phone captures; work/ is gitignored (regenerated on every run).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
RAW="${PROMO_RAW:-$HERE/raw}"
WORK="${PROMO_WORK:-$HERE/work}"
LAYERS="$WORK/layers"
SOUNDS="$REPO/assets/sounds"
OUT="$REPO/store-listing/assets/pourly-promo.mp4"
FPS=30
XF=0.5          # transition length between scenes
INTRO_FRAMES=84 # 2.8 s
OUTRO_FRAMES=114 # 3.8 s

mkdir -p "$WORK/scenes" "$LAYERS"
export INTRO_FRAMES OUTRO_FRAMES
node "$HERE/make-layers.mjs" "$LAYERS"

box() { python3 -c "import json;b=json.load(open('$LAYERS/layout.json'))['$1'];print(b['x'],b['y'],b['w'],b['h'])"; }

# Status bar (y 0-88) and gesture area (y 1876-1920) are always cropped away.
CROP_FULL="crop=864:1788:0:88"
CROP_DAILY="crop=864:1312:0:88"   # Daily screen: content ends ~y1340, drop the empty lower half

# render_scene <id> <duration> <text-slide-dir: -1 from left / 1 from right> <card-source-filter> <inputs...>
# The card-source filter must read the clip inputs (index 1, and 5 if present) and output [src].
render_scene() {
  local id=$1 dur=$2 dir=$3 srcfilter=$4; shift 4
  read -r X Y CW CH < <(box "$id")
  ffmpeg -v error -y \
    -loop 1 -framerate $FPS -t "$dur" -i "$LAYERS/bg_$id.png" \
    "$@" \
    -filter_complex "
      $srcfilter;
      [src]scale=${CW}:${CH}:flags=lanczos,format=rgba[cv];
      [3:v]format=gray,scale=${CW}:${CH}[m];
      [cv][m]alphamerge[ca];
      [ca][4:v]overlay=0:0:format=auto[card];
      [0:v][card]overlay=x=${X}:y='${Y}+36*pow(1-min(t/0.8\,1)\,3)':eval=frame:shortest=0[b1];
      [2:v]format=rgba,fade=t=in:st=0.3:d=0.6:alpha=1[txt];
      [b1][txt]overlay=x='${dir}*50*pow(1-min(max((t-0.3)/0.7\,0)\,1)\,3)':y=0:eval=frame,format=yuv420p[v]" \
    -map "[v]" -t "$dur" -r $FPS -c:v libx264 -preset medium -crf 12 -pix_fmt yuv420p "$WORK/scenes/$id.mp4"
  echo "scene $id done ($dur s)"
}

img() { echo -loop 1 -framerate $FPS -t "$2" -i "$LAYERS/$1"; }

# --- Scene timings (source in/out seconds, speed factor) ---------------------------------
# s1 clip1 level 170: 2.8-10.6 @1.45x
S1_SS=2.8;  S1_TO=10.6; S1_SP=1.45
# s3 clip3 level 262: 2.5-9.7 @1.3x (pours, Hint glow, more pours)
S3_SS=2.5;  S3_TO=9.7;  S3_SP=1.3
# s2 clip2 level 10: 13.0-20.9 @1.25x (last pours, confetti, win card)
S2_SS=13.0; S2_TO=20.9; S2_SP=1.25
# s5 clip5 themes 1.6-6.3 (ends before Home at 6.4 s) + Neon board 10.3-11.6 (Home/dev link 6.4-8.6 s cut)
S5A_SS=1.6; S5A_TO=6.3; S5B_SS=10.3; S5B_TO=11.6; S5_XF=0.3
# s4 clip4 levels scroll: 2.4-9.6 @1.5x
S4_SS=2.4;  S4_TO=9.6;  S4_SP=1.5
# s6 clip6 Daily screen only (Home with dev link ends at 3.45 s): 3.55-end, last frame held
S6_SS=3.55; S6_HOLD=2.4

dur() { python3 -c "print(round(($2-$1)/$3,3))"; }
D1=$(dur $S1_SS $S1_TO $S1_SP); D3=$(dur $S3_SS $S3_TO $S3_SP); D2=$(dur $S2_SS $S2_TO $S2_SP)
D5=$(python3 -c "print(round(($S5A_TO-$S5A_SS)+($S5B_TO-$S5B_SS)-$S5_XF,3))")
D4=$(dur $S4_SS $S4_TO $S4_SP)
CLIP6_LEN=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$RAW/pourly_clip6.mp4")
D6=$(python3 -c "print(round($CLIP6_LEN-$S6_SS-0.05+$S6_HOLD,3))")

clipin() { echo -ss "$2" -to "$3" -i "$RAW/pourly_clip$1.mp4"; }

render_scene s1 "$D1" -1 "[1:v]setpts=(PTS-STARTPTS)/$S1_SP,fps=$FPS,$CROP_FULL[src]" \
  $(clipin 1 $S1_SS $S1_TO) $(img text_s1.png "$D1") $(img mask_s1.png "$D1") $(img rim_s1.png "$D1")
render_scene s3 "$D3" 1 "[1:v]setpts=(PTS-STARTPTS)/$S3_SP,fps=$FPS,$CROP_FULL[src]" \
  $(clipin 3 $S3_SS $S3_TO) $(img text_s3.png "$D3") $(img mask_s3.png "$D3") $(img rim_s3.png "$D3")
render_scene s2 "$D2" -1 "[1:v]setpts=(PTS-STARTPTS)/$S2_SP,fps=$FPS,$CROP_FULL[src]" \
  $(clipin 2 $S2_SS $S2_TO) $(img text_s2.png "$D2") $(img mask_s2.png "$D2") $(img rim_s2.png "$D2")
render_scene s5 "$D5" 1 \
  "[1:v]setpts=PTS-STARTPTS,fps=$FPS,$CROP_FULL,settb=1/$FPS[a];[5:v]setpts=PTS-STARTPTS,fps=$FPS,$CROP_FULL,settb=1/$FPS[b];[a][b]xfade=transition=fade:duration=$S5_XF:offset=$(python3 -c "print($S5A_TO-$S5A_SS-$S5_XF)")[src]" \
  $(clipin 5 $S5A_SS $S5A_TO) $(img text_s5.png "$D5") $(img mask_s5.png "$D5") $(img rim_s5.png "$D5") \
  $(clipin 5 $S5B_SS $S5B_TO)
render_scene s4 "$D4" -1 "[1:v]setpts=(PTS-STARTPTS)/$S4_SP,fps=$FPS,$CROP_FULL[src]" \
  $(clipin 4 $S4_SS $S4_TO) $(img text_s4.png "$D4") $(img mask_s4.png "$D4") $(img rim_s4.png "$D4")
render_scene s6 "$D6" 1 "[1:v]setpts=PTS-STARTPTS,fps=$FPS,$CROP_DAILY,tpad=stop_mode=clone:stop_duration=$S6_HOLD[src]" \
  -ss $S6_SS -i "$RAW/pourly_clip6.mp4" $(img text_s6.png "$D6") $(img mask_s6.png "$D6") $(img rim_s6.png "$D6")

# --- Intro / outro from frame sequences -----------------------------------------------------
ffmpeg -v error -y -framerate $FPS -i "$LAYERS/intro_%03d.png" -c:v libx264 -crf 12 -pix_fmt yuv420p "$WORK/scenes/intro.mp4"
ffmpeg -v error -y -framerate $FPS -i "$LAYERS/outro_%03d.png" -c:v libx264 -crf 12 -pix_fmt yuv420p "$WORK/scenes/outro.mp4"

# --- Timeline -------------------------------------------------------------------------------
ORDER=(intro s1 s3 s2 s5 s4 s6 outro)
TRANS=(fade slideleft slideleft slideleft slideleft slideleft fade)
DURS=()
for s in "${ORDER[@]}"; do
  DURS+=("$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$WORK/scenes/$s.mp4")")
done
# Start time of each scene in the final timeline.
STARTS=($(python3 -c "
d=[float(x) for x in '${DURS[*]}'.split()]; xf=$XF; t=0; out=[]
for i,x in enumerate(d): out.append(round(t,3)); t+=x-xf
print(' '.join(map(str,out)))"))
TOTAL=$(python3 -c "d=[float(x) for x in '${DURS[*]}'.split()]; print(round(sum(d)-$XF*(len(d)-1),3))")
echo "scene starts: ${STARTS[*]}  total: $TOTAL"

inputs=(); for s in "${ORDER[@]}"; do inputs+=(-i "$WORK/scenes/$s.mp4"); done
fc=""; prev="[0:v]"
for i in $(seq 1 $((${#ORDER[@]} - 1))); do
  off=$(python3 -c "print(round(${STARTS[$i]},3))")
  fc+="${prev}[$i:v]xfade=transition=${TRANS[$((i - 1))]}:duration=$XF:offset=$off[x$i];"
  prev="[x$i]"
done
fc+="${prev}fade=t=out:st=$(python3 -c "print($TOTAL-0.6)"):d=0.6,format=yuv420p[v]"
ffmpeg -v error -y "${inputs[@]}" -filter_complex "$fc" -map "[v]" -r $FPS \
  -c:v libx264 -profile:v high -preset slow -crf 18 -pix_fmt yuv420p "$WORK/video_only.mp4"

# --- Audio ----------------------------------------------------------------------------------
node "$HERE/make-music.mjs" "$WORK/music.wav" "$TOTAL"

# Pour moments (source seconds, from motion peaks) and the win-card moment, mapped to the timeline.
SFX=$(python3 -c "
st=dict(zip('${ORDER[*]}'.split(), map(float,'${STARTS[*]}'.split())))
ev=[]
for p in [3.3,4.4,5.6,6.5,7.7,8.9,9.8]: ev.append(('pour', st['s1']+(p-$S1_SS)/$S1_SP))
for p in [3.5,4.5,5.5,6.4,7.6,8.9]:     ev.append(('pour', st['s3']+(p-$S3_SS)/$S3_SP))
for p in [13.5,15.0,16.2]:              ev.append(('pour', st['s2']+(p-$S2_SS)/$S2_SP))
ev.append(('win', st['s2']+(17.3-$S2_SS)/$S2_SP))
ev=[e for i,e in enumerate(e for e in ev if e[0]=='pour') if i%2==0]+[e for e in ev if e[0]!='pour']  # every other pour only
print(' '.join(f'{k}:{int(t*1000)}' for k,t in ev))")
echo "sfx: $SFX"

ain=(-i "$WORK/music.wav"); afc=""; mix="[m]"; n=1; k=0
afc+="[0:a]volume=0.09[m];"
for e in $SFX; do
  name=${e%%:*}; ms=${e##*:}
  ain+=(-i "$SOUNDS/$name.wav")
  vol=0.15; [ "$name" = win ] && vol=0.45
  afc+="[$n:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=$vol,adelay=${ms}|${ms}[e$k];"
  mix+="[e$k]"; n=$((n + 1)); k=$((k + 1))
done
afc+="${mix}amix=inputs=$n:normalize=0:duration=first,afade=t=in:d=0.4,afade=t=out:st=$(python3 -c "print($TOTAL-1.8)"):d=1.8[pre]"
ffmpeg -v error -y "${ain[@]}" -filter_complex "$afc" -map "[pre]" -t "$TOTAL" -ar 48000 -ac 2 "$WORK/mix.wav"

# Fixed gain (no loudnorm: its dynamic mode pushed the music-only parts back up).
ffmpeg -v error -y -i "$WORK/mix.wav" -af "volume=6dB,aresample=48000" -ar 48000 -ac 2 "$WORK/mix_norm.wav"

# --- Final mux ------------------------------------------------------------------------------
ffmpeg -v error -y -i "$WORK/video_only.mp4" -i "$WORK/mix_norm.wav" \
  -map 0:v -map 1:a -c:v copy \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -shortest -movflags +faststart "$OUT"
echo "wrote $OUT"
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_name,profile,width,height,r_frame_rate,sample_rate,channels -of compact "$OUT"
