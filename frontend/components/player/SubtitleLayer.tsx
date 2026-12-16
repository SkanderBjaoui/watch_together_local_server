'use client';

import { useEffect, type RefObject } from 'react';
import type { SubtitleDto, SubtitleStyle } from '@wt/shared';

const sizes = { small: '75%', medium: '100%', large: '140%' };
const backgrounds = { none: 'transparent', semi: 'rgba(0,0,0,0.55)', solid: '#000' };

/** The native text track for SRT/VTT, styled with this user's choices. */
export function VttTrack({
  subtitle,
  videoRef,
}: {
  subtitle: SubtitleDto;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  useEffect(() => {
    const video = videoRef.current;
    const element = video?.querySelector<HTMLTrackElement>(`track[data-id="${subtitle.id}"]`);
    if (element) element.track.mode = 'showing';
  }, [subtitle.id, videoRef]);

  return (
    <track
      key={subtitle.id}
      data-id={subtitle.id}
      kind="subtitles"
      label={subtitle.displayName}
      srcLang={subtitle.language ?? undefined}
      src={`/media/subtitles/${subtitle.id}`}
      default
    />
  );
}

export function CueStyle({ style, raised }: { style: SubtitleStyle; raised: boolean }) {
  return (
    <style>{`
      video.wt-video::cue {
        color: ${style.color};
        background-color: ${backgrounds[style.background]};
        font-size: ${sizes[style.size]};
        font-family: 'Noto Sans Arabic Variable', system-ui, sans-serif;
        ${style.background === 'none' ? 'text-shadow: 0 0 4px #000, 0 2px 2px #000;' : ''}
      }
      video.wt-video::-webkit-media-text-track-container {
        transform: translateY(${raised ? '-5.5rem' : '0'});
        transition: transform 0.2s;
      }
    `}</style>
  );
}

/** ASS and SSA carry their own styling, so libass draws them in a canvas over the video. */
export function useAssSubtitle(videoRef: RefObject<HTMLVideoElement | null>, subtitle: SubtitleDto | undefined) {
  const id = subtitle?.format === 'ass' ? subtitle.id : null;
  useEffect(() => {
    const video = videoRef.current;
    if (!id || !video) return;
    let disposed = false;
    let renderer: { destroy(): Promise<void> } | undefined;
    void import('jassub').then(({ default: JASSUB }) => {
      if (disposed) return;
      // Built by scripts/build-jassub.mjs.
      const part = (file: string) => `${location.origin}/jassub/${file}`;
      const instance = new JASSUB({
        video,
        workerUrl: part('worker.js'),
        wasmUrl: part('jassub-worker.wasm'),
        wasmWorkerUrl: part('jassub-worker.js'),
        modernWasmUrl: part('jassub-worker-modern.wasm'),
        modernWasmWorkerUrl: part('jassub-worker-modern.js'),
        subUrl: `${location.origin}/media/subtitles/${id}`,
        // One font with both Latin and Arabic letters: libass cannot borrow glyphs from a second one.
        fonts: [`${location.origin}/fonts/IBMPlexSansArabic-Regular.woff2`],
        defaultFont: 'ibm plex sans arabic',
        // Never look fonts up on the internet.
        queryFonts: false,
      });
      renderer = instance;
      // It only draws when the video presents a new frame, so a paused film needs a first push.
      void instance.ready.then(() => {
        if (disposed || !video.paused) return;
        void instance.manualRender(
          { expectedDisplayTime: performance.now(), width: video.videoWidth, height: video.videoHeight, mediaTime: video.currentTime },
          true,
        );
      });
    });
    return () => {
      disposed = true;
      void renderer?.destroy().catch(() => {});
    };
  }, [id, videoRef]);
}
