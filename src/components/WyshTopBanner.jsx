import React, { useLayoutEffect, useRef, useState } from 'react';
import { useWysh } from '../WyshContext';

// 흐르는 속도 (px/초). 화면 폭과 상관없이 같은 속도로 흐르게 한다.
const TICKER_SPEED = 60;

/**
 * 끊김 없이 흐르는 전광판.
 * 같은 묶음(문구를 화면을 채울 만큼 반복)을 두 번 이어 붙이고 -50% 만큼 이동시켜
 * 끝에서 처음으로 돌아갈 때 빈 화면이나 튐이 없다.
 * 트랙 폭을 화면 폭(padding-left:100%)에 기대지 않으므로 모바일·태블릿에서도 똑같이 동작한다.
 */
const MarqueeTicker = ({ text }) => {
  const barRef = useRef(null);
  const itemRef = useRef(null);
  const [repeat, setRepeat] = useState(1);
  const [duration, setDuration] = useState(30);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const item = itemRef.current;
    if (!bar || !item) return undefined;

    const measure = () => {
      const itemWidth = item.getBoundingClientRect().width;
      if (!itemWidth) return;
      const next = Math.max(1, Math.ceil(bar.clientWidth / itemWidth));
      setRepeat(next);
      setDuration(Math.max(8, (itemWidth * next) / TICKER_SPEED));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [text]);

  const group = (copy) => (
    <div className="wysh-marquee-group" aria-hidden={copy > 0 ? 'true' : undefined}>
      {Array.from({ length: repeat }, (_, i) => (
        <span
          key={i}
          ref={copy === 0 && i === 0 ? itemRef : undefined}
          className="wysh-marquee-item"
        >
          <span>{text}</span>
          <span className="ticker-separator">•</span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="wysh-marquee-ticker-bar" ref={barRef}>
      <div className="wysh-marquee-track" style={{ animationDuration: `${duration}s` }}>
        {group(0)}
        {group(1)}
      </div>
    </div>
  );
};

const WyshTopBanner = () => {
  const { bannerSettings } = useWysh();

  if (!bannerSettings) return null;

  const {
    topBannerText,
    tickerBannerText,
    topBannerEnabled = true,
    tickerBannerEnabled = true
  } = bannerSettings;

  if (!topBannerEnabled && !tickerBannerEnabled) {
    return null;
  }

  return (
    <div className="wysh-top-banner-container">
      {/* Top Announcement Bar */}
      {topBannerEnabled && topBannerText && (
        <div className="wysh-top-announcement-bar">
          <span>{topBannerText}</span>
        </div>
      )}

      {/* Marquee Ticker Bar */}
      {tickerBannerEnabled && tickerBannerText && (
        <MarqueeTicker text={tickerBannerText} />
      )}
    </div>
  );
};

export default WyshTopBanner;
