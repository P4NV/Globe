import { useRef, useEffect, useState } from 'react'

export default function GlobePopup({ cont, x, y, wrapWidth, wrapHeight, onViewDetails, onMouseLeave }) {
    const popRef     = useRef(null)
    const [pos, setPos] = useState({ left: -9999, top: -9999 })
    const [visible, setVisible] = useState(false)

    const hexColor = '#' + cont.hl.toString(16).padStart(6, '0')
    const PW = 220
    const PH = 192

    useEffect(() => {
        let left = x + 18
        let top  = y - PH / 2
        if (left + PW > wrapWidth  - 8) left = x - PW - 18
        if (left < 8) left = 8
        if (top  < 8) top  = 8
        if (top + PH > wrapHeight - 8) top = wrapHeight - PH - 8
        setPos({ left, top })
        // Small delay so the position is set before we fade in
        requestAnimationFrame(() => setVisible(true))
    }, [x, y, wrapWidth, wrapHeight])

    return (
        <div
            ref={popRef}
            onMouseLeave={onMouseLeave}
            style={{
                position:       'absolute',
                left:           pos.left,
                top:            pos.top,
                width:          PW,
                background:     'rgba(5,7,16,0.94)',
                border:         '1px solid rgba(255,255,255,0.11)',
                borderRadius:   13,
                padding:        '14px 16px 11px',
                pointerEvents:  'auto',
                opacity:        visible ? 1 : 0,
                transform:      visible ? 'translateY(0) scale(1)' : 'translateY(6px) scale(0.97)',
                transition:     'opacity 0.15s ease, transform 0.15s ease',
                fontFamily:     'system-ui, sans-serif',
                boxShadow:      '0 16px 48px rgba(0,0,0,0.8)',
                zIndex:         10,
            }}
        >
            {/* Header */}
            <div style={{
                fontSize:      10,
                fontWeight:    700,
                color:         hexColor,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                marginBottom:  8,
                paddingBottom: 7,
                borderBottom:  '1px solid rgba(255,255,255,0.09)',
            }}>
                {cont.name}
            </div>

            {/* Data rows */}
            {Object.entries(cont.data).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 0' }}>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.05em' }}>
            {k.toUpperCase()}
          </span>
                    <span style={{ fontSize: 11, color: '#fff', fontWeight: 500 }}>
            {v}
          </span>
                </div>
            ))}

            {/* CTA */}
            <button
                onClick={onViewDetails}
                style={{
                    marginTop:     10,
                    width:         '100%',
                    padding:       6,
                    borderRadius:  8,
                    background:    'rgba(255,255,255,0.06)',
                    border:        '1px solid rgba(255,255,255,0.13)',
                    color:         'rgba(255,255,255,0.65)',
                    fontSize:      10,
                    letterSpacing: '0.09em',
                    cursor:        'pointer',
                    fontFamily:    'inherit',
                    transition:    'background 0.15s',
                }}
                onMouseOver={e => e.currentTarget.style.background = 'rgba(255,255,255,0.13)'}
                onMouseOut={e  => e.currentTarget.style.background = 'rgba(255,255,255,0.06)'}
            >
                VIEW DETAILS →
            </button>
        </div>
    )
}