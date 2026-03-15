import { useEffect, useRef, useCallback } from 'react'
import * as THREE from 'three'
import { CONTINENTS, POLYS } from './GlobeData.js'
import GlobePopup from './GlobePopUp.jsx'
import { createPortal } from 'react-dom'
import { useState } from 'react'

const SZ = 560

// ── Geometry helpers ────────────────────────────────────────────────────────

function ll2v(lat, lon, r = 1.006) {
    const phi = ((90 - lat) * Math.PI) / 180
    const th  = ((lon + 180) * Math.PI) / 180
    return new THREE.Vector3(
        -r * Math.sin(phi) * Math.cos(th),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(th),
    )
}

function ptInPoly(lat, lon, poly) {
    let inside = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][1], yi = poly[i][0]
        const xj = poly[j][1], yj = poly[j][0]
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
            inside = !inside
    }
    return inside
}

function genDots(polygons, step) {
    let la = 90, lb = -90, loa = 180, lob = -180
    polygons.forEach(p =>
        p.forEach(([a, o]) => {
            la  = Math.min(la,  a); lb  = Math.max(lb,  a)
            loa = Math.min(loa, o); lob = Math.max(lob, o)
        }),
    )
    const pts = []
    let rowIdx = 0
    for (let lat = la; lat <= lb; lat += step) {
        const offset  = rowIdx % 2 === 0 ? 0 : step * 0.5
        const cosLat  = Math.max(0.12, Math.cos((lat * Math.PI) / 180))
        const lonStep = step / cosLat
        for (let lon = loa + offset; lon <= lob; lon += lonStep) {
            for (const poly of polygons) {
                if (ptInPoly(lat, lon, poly)) {
                    pts.push([lat, lon, rowIdx])
                    break
                }
            }
        }
        rowIdx++
    }
    return pts
}

function buildHitMesh(polygons) {
    const R   = 1.013
    const pos = [], idx = []
    polygons.forEach(poly => {
        let cLa = 0, cLo = 0
        poly.forEach(([a, o]) => { cLa += a; cLo += o })
        cLa /= poly.length
        cLo /= poly.length
        const base = pos.length / 3
        const cv   = ll2v(cLa, cLo, R)
        pos.push(cv.x, cv.y, cv.z)
        poly.forEach(([a, o]) => {
            const v = ll2v(a, o, R)
            pos.push(v.x, v.y, v.z)
        })
        for (let i = 0; i < poly.length; i++)
            idx.push(base, base + 1 + i, base + 1 + ((i + 1) % poly.length))
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
    geo.setIndex(idx)
    return new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
            transparent: true,
            opacity:     0,
            side:        THREE.FrontSide,
            depthWrite:  false,
        }),
    )
}

function makeHaloTexture(inner, outer, stops) {
    const c   = document.createElement('canvas')
    c.width   = c.height = 512
    const ctx = c.getContext('2d')
    const g   = ctx.createRadialGradient(256, 256, inner, 256, 256, outer)
    stops.forEach(([t, s]) => g.addColorStop(t, s))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 512, 512)
    return new THREE.CanvasTexture(c)
}

// ── Component ───────────────────────────────────────────────────────────────

export default function EarthGlobe({ onContinentClick }) {
    const wrapRef   = useRef(null)
    const canvasRef = useRef(null)

    // Three.js refs — never trigger re-renders
    const threeRef = useRef({
        renderer:   null,
        scene:      null,
        camera:     null,
        earth:      null,
        hitMeshes:  [],
        dotMeshes:  {},
        raycaster:  new THREE.Raycaster(),
        mouse:      new THREE.Vector2(),
        speed:      0.0013,
        targetSpeed:0.0013,
        activeId:   null,
        isDrag:     false,
        dragMoved:  false,
        dpx: 0, dpy: 0,
        vx:  0, vy:  0,
        animId:     null,
    })

    const [popup, setPopup] = useState(null)
    // { cont, x, y } — x/y relative to wrap div

    // ── Highlight helper ──────────────────────────────────────────────────────
    const setHighlight = useCallback((id, on) => {
        const { dotMeshes } = threeRef.current
        if (!dotMeshes[id]) return
        const cont  = CONTINENTS.find(c => c.id === id)
        const color = on ? cont.hl : 0xffffff
        dotMeshes[id].forEach(m => m.material.color.setHex(color))
    }, [])

    // ── Init Three.js ─────────────────────────────────────────────────────────
    useEffect(() => {
        const t      = threeRef.current
        const canvas = canvasRef.current
        const wrap   = wrapRef.current

        // Renderer
        t.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
        t.renderer.setSize(SZ, SZ)
        t.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        t.renderer.setClearColor(0x06070f, 1)

        // Scene + Camera
        t.scene  = new THREE.Scene()
        t.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
        t.camera.position.set(0, 0, 3.3)

        // Lights
        t.scene.add(new THREE.AmbientLight(0xffffff, 0.06))
        const key = new THREE.DirectionalLight(0xffffff, 0.4)
        key.position.set(5, 3, 5)
        t.scene.add(key)

        // Earth sphere
        t.earth = new THREE.Mesh(
            new THREE.SphereGeometry(1, 96, 96),
            new THREE.MeshStandardMaterial({ color: 0x03040a, roughness: 1, metalness: 0 }),
        )
        t.scene.add(t.earth)

        // Dots + hit meshes
        const dotGeoLg = new THREE.SphereGeometry(0.0062, 6, 6)
        const dotGeoSm = new THREE.SphereGeometry(0.0038, 6, 6)
        const dummy    = new THREE.Object3D()

        CONTINENTS.forEach(cont => {
            const polys = POLYS[cont.id]
            const pts   = genDots(polys, cont.step)

            if (pts.length) {
                const lgPts = pts.filter(p => p[2] % 2 === 0)
                const smPts = pts.filter(p => p[2] % 2 !== 0)

                const matLg  = new THREE.MeshBasicMaterial({ color: 0xffffff })
                const matSm  = new THREE.MeshBasicMaterial({ color: 0xffffff })
                const meshLg = new THREE.InstancedMesh(dotGeoLg, matLg, lgPts.length || 1)
                const meshSm = new THREE.InstancedMesh(dotGeoSm, matSm, smPts.length || 1)

                lgPts.forEach(([lat, lon], i) => {
                    const v = ll2v(lat, lon)
                    dummy.position.copy(v); dummy.lookAt(0, 0, 0); dummy.updateMatrix()
                    meshLg.setMatrixAt(i, dummy.matrix)
                })
                smPts.forEach(([lat, lon], i) => {
                    const v = ll2v(lat, lon)
                    dummy.position.copy(v); dummy.lookAt(0, 0, 0); dummy.updateMatrix()
                    meshSm.setMatrixAt(i, dummy.matrix)
                })
                meshLg.instanceMatrix.needsUpdate = true
                meshSm.instanceMatrix.needsUpdate = true
                t.earth.add(meshLg)
                t.earth.add(meshSm)
                t.dotMeshes[cont.id] = [meshLg, meshSm]
            }

            const hit      = buildHitMesh(polys)
            hit.userData   = cont
            t.earth.add(hit)
            t.hitMeshes.push(hit)
        })

        // Rim glow
        const rim = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: makeHaloTexture(186, 256, [
                    [0,    'rgba(255,255,255,0)'],
                    [0.58, 'rgba(255,255,255,0)'],
                    [0.72, 'rgba(220,232,255,0.08)'],
                    [0.82, 'rgba(215,228,255,0.28)'],
                    [0.89, 'rgba(210,226,255,0.52)'],
                    [0.94, 'rgba(208,224,255,0.62)'],
                    [0.97, 'rgba(205,222,255,0.38)'],
                    [1,    'rgba(200,218,255,0)'],
                ]),
                transparent: true,
                depthWrite:  false,
                blending:    THREE.AdditiveBlending,
            }),
        )
        rim.scale.set(2.17, 2.17, 1)
        t.scene.add(rim)

        const haze = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: makeHaloTexture(200, 256, [
                    [0,    'rgba(255,255,255,0)'],
                    [0.72, 'rgba(255,255,255,0)'],
                    [0.84, 'rgba(180,195,240,0.05)'],
                    [0.93, 'rgba(160,180,230,0.1)'],
                    [1,    'rgba(140,165,220,0)'],
                ]),
                transparent: true,
                depthWrite:  false,
                blending:    THREE.AdditiveBlending,
                opacity:     0.7,
            }),
        )
        haze.scale.set(2.5, 2.5, 1)
        t.scene.add(haze)

        // Stars
        const sg = new THREE.BufferGeometry()
        const sp = new Float32Array(1400 * 3)
        for (let i = 0; i < sp.length; i++) sp[i] = (Math.random() - 0.5) * 80
        sg.setAttribute('position', new THREE.BufferAttribute(sp, 3))
        t.scene.add(
            new THREE.Points(
                sg,
                new THREE.PointsMaterial({ color: 0xffffff, size: 0.05, sizeAttenuation: true }),
            ),
        )

        // Animate loop
        const animate = () => {
            t.animId = requestAnimationFrame(animate)
            t.speed += (t.targetSpeed - t.speed) * 0.04
            if (!t.isDrag) {
                t.earth.rotation.y += t.speed
                t.vx *= 0.93; t.vy *= 0.93
                t.earth.rotation.y += t.vx
                t.earth.rotation.x += t.vy
            }
            t.renderer.render(t.scene, t.camera)
        }
        animate()

        // Resize observer
        const ro = new ResizeObserver(() => {
            if (!wrap) return
            const w = wrap.offsetWidth
            t.renderer.setSize(w, w)
            t.camera.updateProjectionMatrix()
        })
        ro.observe(wrap)

        return () => {
            cancelAnimationFrame(t.animId)
            ro.disconnect()
            t.renderer.dispose()
            // Dispose geometries + materials
            t.hitMeshes.forEach(m => { m.geometry.dispose(); m.material.dispose() })
            Object.values(t.dotMeshes).forEach(arr =>
                arr.forEach(m => { m.geometry.dispose(); m.material.dispose() }),
            )
        }
    }, []) // run once on mount

    // ── Mouse handlers ────────────────────────────────────────────────────────
    const handleMouseMove = useCallback(
        e => {
            const t = threeRef.current
            if (t.isDrag) return

            const r  = canvasRef.current.getBoundingClientRect()
            const ex = ((e.clientX - r.left) / r.width)  * SZ
            const ey = ((e.clientY - r.top)  / r.height) * SZ

            t.mouse.set((ex / SZ) * 2 - 1, -(( ey / SZ) * 2 - 1))
            t.raycaster.setFromCamera(t.mouse, t.camera)
            const hits = t.raycaster.intersectObjects(t.hitMeshes, false)

            if (hits.length > 0) {
                const cont = hits[0].object.userData
                canvasRef.current.style.cursor = 'pointer'

                if (cont.id !== t.activeId) {
                    if (t.activeId) setHighlight(t.activeId, false)
                    t.activeId    = cont.id
                    t.targetSpeed = 0
                    setHighlight(cont.id, true)

                    // Anchor popup at first-contact position, relative to wrap
                    const wRect = wrapRef.current.getBoundingClientRect()
                    const cRect = canvasRef.current.getBoundingClientRect()
                    const absX  = (cRect.left - wRect.left) + (ex / SZ) * cRect.width
                    const absY  = (cRect.top  - wRect.top)  + (ey / SZ) * cRect.height
                    setPopup({ cont, x: absX, y: absY })
                }
            } else {
                if (t.activeId) {
                    setHighlight(t.activeId, false)
                    t.activeId = null
                }
                t.targetSpeed = 0.0013
                canvasRef.current.style.cursor = 'grab'
                setPopup(null)
            }
        },
        [setHighlight],
    )

    const handleMouseLeave = useCallback(() => {
        const t = threeRef.current
        if (t.activeId) { setHighlight(t.activeId, false); t.activeId = null }
        t.targetSpeed = 0.0013
        setPopup(null)
    }, [setHighlight])

    const handleMouseDown = useCallback(e => {
        const t    = threeRef.current
        t.isDrag   = true
        t.dragMoved = false
        t.dpx      = e.clientX
        t.dpy      = e.clientY
        t.vx = t.vy = 0
    }, [])

    const handleClick = useCallback(
        e => {
            const t = threeRef.current
            if (t.dragMoved) { t.dragMoved = false; return }
            const r = canvasRef.current.getBoundingClientRect()
            t.mouse.set(
                ((e.clientX - r.left) / r.width)  * 2 - 1,
                -((e.clientY - r.top) / r.height) * 2 + 1,
            )
            t.raycaster.setFromCamera(t.mouse, t.camera)
            const hits = t.raycaster.intersectObjects(t.hitMeshes, false)
            if (hits.length > 0) onContinentClick?.(hits[0].object.userData)
        },
        [onContinentClick],
    )

    // Global drag listeners (attached once)
    useEffect(() => {
        const onMove = e => {
            const t = threeRef.current
            if (!t.isDrag) return
            const dx = e.clientX - t.dpx
            const dy = e.clientY - t.dpy
            if (Math.abs(dx) + Math.abs(dy) > 2) t.dragMoved = true
            t.vx = dx * 0.005
            t.vy = dy * 0.005
            t.earth.rotation.y += t.vx
            t.earth.rotation.x += t.vy
            t.dpx = e.clientX
            t.dpy = e.clientY
        }
        const onUp = () => { threeRef.current.isDrag = false }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup',   onUp)
        return () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup',   onUp)
        }
    }, [])

    return (
        <div
            ref={wrapRef}
            style={{
                width:          '560px',
                height:         '560px',
                background:     '#06070f',
                borderRadius:   '12px',
                overflow:       'hidden',
                display:        'flex',
                alignItems:     'center',
                justifyContent: 'center',
                position:       'relative',
            }}
        >
            <canvas
                ref={canvasRef}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                onMouseDown={handleMouseDown}
                onClick={handleClick}
                style={{ display: 'block', cursor: 'grab' }}
            />

            {popup && (
                <GlobePopup
                    cont={popup.cont}
                    x={popup.x}
                    y={popup.y}
                    wrapWidth={wrapRef.current?.offsetWidth  ?? SZ}
                    wrapHeight={wrapRef.current?.offsetHeight ?? SZ}
                    onViewDetails={() => onContinentClick?.(popup.cont)}
                    onMouseLeave={() => {
                        if (!threeRef.current.activeId) setPopup(null)
                    }}
                />
            )}
        </div>
    )
}