import React from 'react';

export function BrandMark({ size = 42 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="brand-green" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2AD67C" />
          <stop offset="1" stopColor="#05A34D" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="42" height="42" rx="14" fill="url(#brand-green)" />
      <path d="M33 3h2c5.523 0 10 4.477 10 10v2c-6.5.6-11.4-3.4-12-12Z" fill="#FFD65A" />
      <path d="M35.2 5.2c1.8 4.1 4.5 6.9 8.7 8.8" stroke="#14251D" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16.5 20.2c.9-1.7 3.4-1.7 4.2 0" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="31.6" cy="19.8" r="1.9" fill="#fff" />
      <path d="M17.2 27.2c1.8 3.5 4.3 5.2 7.4 5.2 3.2 0 5.7-1.7 7.4-5.2" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="14.2" cy="26" r="2" fill="#FF8B5E" opacity=".9" />
      <circle cx="34.6" cy="25.6" r="2" fill="#FF8B5E" opacity=".9" />
    </svg>
  );
}

export function EmptyIllustration() {
  return (
    <svg className="empty-art" viewBox="0 0 360 240" fill="none" aria-hidden="true">
      <ellipse cx="180" cy="208" rx="118" ry="13" fill="#14251D" opacity=".08" />
      <g className="float-a">
        <rect x="74" y="54" width="132" height="132" rx="34" transform="rotate(-12 74 54)" fill="#FF8B5E" stroke="#17251D" strokeWidth="4" />
        <circle cx="112" cy="104" r="7.5" fill="#17251D" />
        <circle cx="152" cy="92" r="7.5" fill="#17251D" />
        <path d="M118 128c13 12 29 10 40-5" stroke="#17251D" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g className="float-b">
        <rect x="146" y="48" width="144" height="144" rx="36" transform="rotate(7 146 48)" fill="#07C160" stroke="#17251D" strokeWidth="4.5" />
        <rect x="153" y="55" width="130" height="130" rx="30" transform="rotate(7 153 55)" stroke="#fff" strokeWidth="5" opacity=".95" />
        <path d="M190 108c4-9 17-8 19 3" stroke="#fff" strokeWidth="6.5" strokeLinecap="round" />
        <circle cx="237" cy="120" r="5.5" fill="#fff" />
        <path d="M193 143c10 13 30 15 45 2" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
        <circle cx="180" cy="136" r="6" fill="#FFD65A" />
        <circle cx="262" cy="134" r="6" fill="#FFD65A" />
      </g>
      <g className="float-c">
        <rect x="236" y="24" width="74" height="38" rx="19" fill="#FFD65A" stroke="#17251D" strokeWidth="4" />
        <path d="M257 35l12 8-12 8V35Z" fill="#17251D" />
        <text x="278" y="50" fontFamily="Bahnschrift, Segoe UI, sans-serif" fontWeight="700" fontSize="18" fill="#17251D">GIF</text>
      </g>
      <g className="float-d">
        <path d="M62 30c7 1 11 5 12 12 1-7 5-11 12-12-7-1-11-5-12-12-1 7-5 11-12 12Z" fill="#17251D" />
        <circle cx="310" cy="146" r="7" fill="#2AD67C" />
        <path d="M48 150l4 9 9 4-9 4-4 9-4-9-9-4 9-4 4-9Z" fill="#FF8B5E" stroke="#17251D" strokeWidth="2.5" strokeLinejoin="round" />
      </g>
      <g className="float-b">
        <path d="M90 198c26 10 159 14 196-4" stroke="#17251D" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 10" />
      </g>
    </svg>
  );
}

export function ChatPreview({ src, alt = '' }) {
  return (
    <div className="chat-mini" aria-label="微信聊天效果预览">
      <div className="chat-mini-top">
        <span className="chat-mini-title">微信聊天</span>
        <span className="chat-mini-dot" />
      </div>
      <div className="chat-mini-body">
        <div className="chat-mini-avatar">我</div>
        <div className="chat-mini-bubble">
          <img src={src} alt={alt} draggable="false" />
        </div>
      </div>
    </div>
  );
}
