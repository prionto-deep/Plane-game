import * as THREE from 'three';
import { FLIGHT, WORLD } from './constants.js';
import { BULLET_SPEED } from './weapons.js';

const HUD_PRIMARY = '#67f2c8';
const HUD_AMBER = '#ffae42';
const HUD_RED = '#ff4d4d';
const HUD_DIM = 'rgba(103, 242, 200, 0.42)';
const HUD_SHADOW = 'rgba(0, 0, 0, 0.65)';

export class TacticalHUD {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;
    this.radarSweep = 0;
    this._projVec = new THREE.Vector3();
    this._leadVec = new THREE.Vector3();
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width, height) {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  clear() {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  projectToScreen(worldPos, camera) {
    this._projVec.copy(worldPos).project(camera);
    if (this._projVec.z > 1 || this._projVec.z < -1) return null;
    return {
      x: (this._projVec.x * 0.5 + 0.5) * this.width,
      y: (-this._projVec.y * 0.5 + 0.5) * this.height,
    };
  }

  render(dt, flightState, jetPos, gateMarkers, cameraMode, timeSec, camera, combat = null) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    this.radarSweep = (this.radarSweep + dt * 2.1) % (Math.PI * 2);

    ctx.save();
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = HUD_SHADOW;
    ctx.shadowBlur = 4;

    const mainColor = flightState.isStalling ? HUD_RED : HUD_PRIMARY;

    // 1. Artificial Horizon, Pitch Ladder & Velocity Vector (FPM)
    this.drawArtificialHorizon(ctx, cx, cy, flightState, mainColor, cameraMode, camera.fov);

    // 2. Combat Target Boxes, IR Lock-On Diamond & Lead-Pip Reticle
    if (combat) {
      this.drawCombatTargets(ctx, cx, cy, jetPos, camera, combat, timeSec);
    }

    // 3. Top Heading Tape
    this.drawHeadingTape(ctx, cx, 44, flightState.headingDeg, mainColor);

    // 4. Left Speed / Mach / Throttle Tape
    this.drawSpeedBlock(ctx, Math.max(76, cx - 290), cy, flightState, mainColor);

    // 5. Right Altitude / VSI / G-Load Block
    this.drawAltitudeBlock(ctx, Math.min(w - 76, cx + 290), cy, flightState, mainColor);

    // 6. Bottom-left Radar (with enemies & active missiles!)
    const radarR = Math.min(82, Math.max(62, Math.min(w, h) * 0.11));
    this.drawRadar(ctx, 28 + radarR, h - 54 - radarR, radarR, flightState, jetPos, gateMarkers, combat);

    // 7. Bottom-right Health & Weapons Ammo Block
    this.drawStatusBlock(ctx, w - 28, h - 54, flightState, combat);

    // 8. Warnings (Stall / Low Alt / Incoming Missile RWR)
    this.drawWarnings(ctx, cx, cy, flightState, timeSec, combat);

    ctx.restore();
  }

  drawCombatTargets(ctx, cx, cy, jetPos, camera, combat, timeSec) {
    const { enemies, weapons } = combat;
    const lockTarget = weapons.lockTarget;
    const isLocked = weapons.isLocked;
    const lockProg = weapons.lockProgress;

    for (const e of enemies) {
      if (!e.alive) continue;
      const dist = e.pos.distanceTo(jetPos);
      const p = this.projectToScreen(e.pos, camera);

      if (!p || p.x < 10 || p.x > this.width - 10 || p.y < 10 || p.y > this.height - 10) {
        // Off-screen edge pointer chevron toward hostile jet
        const toE = this._projVec.copy(e.pos).sub(jetPos);
        toE.applyQuaternion(camera.quaternion.clone().invert());
        const ang = Math.atan2(-toE.y, toE.x);
        const rx = cx + Math.cos(ang) * Math.min(cx - 46, 290);
        const ry = cy + Math.sin(ang) * Math.min(cy - 54, 210);
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(ang);
        ctx.fillStyle = e.isAce ? HUD_RED : HUD_AMBER;
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-5, -5);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        continue;
      }

      const isTarget = e === lockTarget;
      const col = isTarget ? (isLocked ? HUD_RED : HUD_AMBER) : e.isAce ? '#ff6c4a' : '#ffae42';
      const boxR = Math.max(12, Math.min(26, 26000 / Math.max(dist, 300)));

      // Crisp tactical corner brackets around enemy jet
      ctx.strokeStyle = col;
      ctx.lineWidth = isTarget ? 2.0 : 1.4;
      const br = boxR * 0.42;
      ctx.beginPath();
      ctx.moveTo(p.x - boxR, p.y - boxR + br);
      ctx.lineTo(p.x - boxR, p.y - boxR);
      ctx.lineTo(p.x - boxR + br, p.y - boxR);
      ctx.moveTo(p.x + boxR - br, p.y - boxR);
      ctx.lineTo(p.x + boxR, p.y - boxR);
      ctx.lineTo(p.x + boxR, p.y - boxR + br);
      ctx.moveTo(p.x - boxR, p.y + boxR - br);
      ctx.lineTo(p.x - boxR, p.y + boxR);
      ctx.lineTo(p.x - boxR + br, p.y + boxR);
      ctx.moveTo(p.x + boxR - br, p.y + boxR);
      ctx.lineTo(p.x + boxR, p.y + boxR);
      ctx.lineTo(p.x + boxR, p.y + boxR - br);
      ctx.stroke();

      // Tiny HP bar & range label
      const hpFrac = Math.max(0, Math.min(1, e.hp / e.maxHp));
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(p.x - 16, p.y - boxR - 9, 32, 3);
      ctx.fillStyle = col;
      ctx.fillRect(p.x - 16, p.y - boxR - 9, 32 * hpFrac, 3);

      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = col;
      ctx.fillText(`${Math.round(dist)}m${e.isAce ? ' ★' : ''}`, p.x, p.y + boxR + 4);

      // IR Lock-On Diamond & closing ring
      if (isTarget) {
        const dr = isLocked ? boxR + 7 : boxR + 7 + (1 - lockProg) * 32;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = isLocked ? HUD_RED : HUD_AMBER;
        ctx.lineWidth = isLocked ? 2.2 : 1.5;
        ctx.setLineDash(isLocked ? [] : [5, 4]);
        ctx.strokeRect(-dr * 0.72, -dr * 0.72, dr * 1.44, dr * 1.44);
        ctx.setLineDash([]);
        ctx.restore();

        if (isLocked) {
          const blink = Math.floor(timeSec * 10) % 2 === 0;
          ctx.fillStyle = blink ? HUD_RED : HUD_AMBER;
          ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textBaseline = 'bottom';
          ctx.fillText('LOCK [F]', p.x, p.y - boxR - 14);
        }

        // Ballistic Cannon Lead-Pip Reticle (for range < 1800m)
        if (dist < 1850) {
          const tFlight = dist / BULLET_SPEED;
          this._leadVec.copy(e.pos).addScaledVector(e.vel, tFlight);
          const lp = this.projectToScreen(this._leadVec, camera);
          if (lp) {
            ctx.strokeStyle = HUD_PRIMARY;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.setLineDash([3, 3]);
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(lp.x, lp.y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, 8, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = HUD_PRIMARY;
            ctx.beginPath();
            ctx.arc(lp.x, lp.y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Center Hit-Confirmation X flash
    if (weapons.hitMarkerTimer > 0) {
      ctx.strokeStyle = HUD_AMBER;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 12); ctx.lineTo(cx - 5, cy - 5);
      ctx.moveTo(cx + 12, cy - 12); ctx.lineTo(cx + 5, cy - 5);
      ctx.moveTo(cx - 12, cy + 12); ctx.lineTo(cx - 5, cy + 5);
      ctx.moveTo(cx + 12, cy + 12); ctx.lineTo(cx + 5, cy + 5);
      ctx.stroke();
    }
  }

  drawArtificialHorizon(ctx, cx, cy, s, mainColor, cameraMode, cameraFovDeg) {
    const fovRad = ((cameraFovDeg || 60) * Math.PI) / 180;
    const focalPx = (this.height * 0.5) / Math.tan(fovRad * 0.5);
    const pxPerDeg = focalPx * (Math.PI / 180);

    const clipW = Math.min(360, this.width * 0.42);
    const clipH = Math.min(320, this.height * 0.52);

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - clipW * 0.5, cy - clipH * 0.5, clipW, clipH);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(s.rollRad);

    const pitchShift = s.pitchDeg * pxPerDeg;
    const halfSpan = 88;
    const gap = 24;

    ctx.strokeStyle = mainColor;
    ctx.fillStyle = mainColor;
    ctx.textBaseline = 'middle';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    ctx.lineWidth = 1.8;
    const hY = pitchShift;
    if (hY > -clipH && hY < clipH) {
      ctx.beginPath();
      ctx.moveTo(-140, hY); ctx.lineTo(-gap, hY);
      ctx.moveTo(gap, hY); ctx.lineTo(140, hY);
      ctx.stroke();
    }

    for (let deg = -80; deg <= 80; deg += 10) {
      if (deg === 0) continue;
      const y = pitchShift - deg * pxPerDeg;
      if (y < -clipH * 0.65 || y > clipH * 0.65) continue;

      const isNeg = deg < 0;
      const tickDir = isNeg ? -1 : 1;

      ctx.lineWidth = 1.25;
      ctx.setLineDash(isNeg ? [6, 5] : []);
      ctx.beginPath();
      ctx.moveTo(-halfSpan, y); ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y); ctx.lineTo(halfSpan, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-halfSpan, y); ctx.lineTo(-halfSpan, y + tickDir * 7);
      ctx.moveTo(halfSpan, y); ctx.lineTo(halfSpan, y + tickDir * 7);
      ctx.stroke();

      const lbl = `${deg > 0 ? '+' : ''}${deg}`;
      ctx.textAlign = 'right';
      ctx.fillText(lbl, -halfSpan - 6, y);
      ctx.textAlign = 'left';
      ctx.fillText(lbl, halfSpan + 6, y);
    }

    ctx.restore();

    // Bank angle arc
    ctx.save();
    ctx.translate(cx, cy);
    const arcR = Math.min(138, this.height * 0.22);
    ctx.strokeStyle = HUD_DIM;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, arcR, -Math.PI * 0.5 - 0.55, -Math.PI * 0.5 + 0.55);
    ctx.stroke();
    for (const deg of [-30, -20, -10, 0, 10, 20, 30]) {
      const a = -Math.PI * 0.5 + (deg * Math.PI) / 180;
      const len = deg % 30 === 0 ? 9 : 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * arcR, Math.sin(a) * arcR);
      ctx.lineTo(Math.cos(a) * (arcR + len), Math.sin(a) * (arcR + len));
      ctx.stroke();
    }
    ctx.save();
    ctx.rotate(Math.max(-0.55, Math.min(0.55, s.rollRad)));
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.moveTo(0, -arcR + 2);
    ctx.lineTo(-5, -arcR + 10);
    ctx.lineTo(5, -arcR + 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();

    // Boresight W-mark
    ctx.strokeStyle = HUD_AMBER;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy);
    ctx.lineTo(cx - 8, cy);
    ctx.lineTo(cx - 4, cy + 5);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + 4, cy + 5);
    ctx.lineTo(cx + 8, cy);
    ctx.lineTo(cx + 22, cy);
    ctx.stroke();

    // Flight Path Marker
    if (s.localVelDir && s.localVelDir.z < -0.1) {
      const fpmX = cx + (s.localVelDir.x / -s.localVelDir.z) * focalPx * (cameraMode === 'cockpit' ? 1 : 0.72);
      const fpmY = cy + (-s.localVelDir.y / -s.localVelDir.z) * focalPx * (cameraMode === 'cockpit' ? 1 : 0.72);
      const fx = Math.max(cx - 160, Math.min(cx + 160, fpmX));
      const fy = Math.max(cy - 140, Math.min(cy + 140, fpmY));
      ctx.strokeStyle = mainColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(fx, fy, 7, 0, Math.PI * 2);
      ctx.moveTo(fx - 15, fy); ctx.lineTo(fx - 7, fy);
      ctx.moveTo(fx + 7, fy); ctx.lineTo(fx + 15, fy);
      ctx.moveTo(fx, fy - 7); ctx.lineTo(fx, fy - 12);
      ctx.stroke();
    }
  }

  drawHeadingTape(ctx, cx, y, headingDeg, mainColor) {
    const tapeW = Math.min(340, this.width * 0.42);
    const pxPerDeg = 4.2;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 20, 0.34)';
    ctx.fillRect(cx - tapeW * 0.5, y - 22, tapeW, 34);
    ctx.strokeStyle = HUD_DIM;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - tapeW * 0.5, y - 22, tapeW, 34);

    ctx.beginPath();
    ctx.rect(cx - tapeW * 0.5, y - 22, tapeW, 34);
    ctx.clip();

    ctx.strokeStyle = mainColor;
    ctx.fillStyle = mainColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const startDeg = Math.floor((headingDeg - 45) / 5) * 5;
    const endDeg = Math.ceil((headingDeg + 45) / 5) * 5;
    for (let d = startDeg; d <= endDeg; d += 5) {
      const norm = ((d % 360) + 360) % 360;
      const tx = cx + (d - headingDeg) * pxPerDeg;
      const major = norm % 15 === 0;
      ctx.beginPath();
      ctx.moveTo(tx, y + 12);
      ctx.lineTo(tx, y + (major ? 2 : 7));
      ctx.stroke();
      if (major) {
        let lbl = String(norm).padStart(3, '0');
        if (norm === 0) lbl = 'N';
        else if (norm === 90) lbl = 'E';
        else if (norm === 180) lbl = 'S';
        else if (norm === 270) lbl = 'W';
        ctx.fillText(lbl, tx, y - 2);
      }
    }
    ctx.restore();

    const hdgText = String(Math.round(headingDeg) % 360).padStart(3, '0') + '°';
    ctx.fillStyle = 'rgba(8, 16, 26, 0.8)';
    ctx.fillRect(cx - 26, y + 15, 52, 20);
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - 26, y + 15, 52, 20);
    ctx.fillStyle = mainColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(hdgText, cx, y + 25);

    ctx.beginPath();
    ctx.moveTo(cx, y + 11);
    ctx.lineTo(cx - 5, y + 16);
    ctx.lineTo(cx + 5, y + 16);
    ctx.closePath();
    ctx.fill();
  }

  drawSpeedBlock(ctx, x, cy, s, mainColor) {
    const tapeH = 210;
    const top = cy - tapeH * 0.5;
    const pxPerKt = 1.4;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 20, 0.34)';
    ctx.fillRect(x - 52, top, 60, tapeH);
    ctx.strokeStyle = HUD_DIM;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 8, top); ctx.lineTo(x + 8, top + tapeH);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 52, top, 60, tapeH);
    ctx.clip();
    ctx.strokeStyle = mainColor;
    ctx.fillStyle = mainColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const minKt = Math.max(0, Math.floor((s.speedKts - 90) / 20) * 20);
    const maxKt = Math.ceil((s.speedKts + 90) / 20) * 20;
    for (let kt = minKt; kt <= maxKt; kt += 20) {
      const ty = cy - (kt - s.speedKts) * pxPerKt;
      ctx.beginPath(); ctx.moveTo(x + 8, ty); ctx.lineTo(x, ty); ctx.stroke();
      ctx.fillText(String(kt), x - 4, ty);
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(8, 16, 26, 0.88)';
    ctx.fillRect(x - 62, cy - 15, 72, 30);
    ctx.strokeStyle = s.isStallWarning ? HUD_RED : mainColor;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x - 62, cy - 15, 72, 30);
    ctx.fillStyle = s.isStallWarning ? HUD_RED : mainColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(String(Math.round(s.speedKts)), x + 2, cy - 1);

    ctx.textAlign = 'left';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = HUD_DIM;
    ctx.fillText('IAS KTS', x - 58, top - 10);

    const transonic = s.mach >= 0.92 && s.mach <= 1.05;
    ctx.fillStyle = transonic ? HUD_AMBER : mainColor;
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`M ${s.mach.toFixed(2)}`, x - 58, top + tapeH + 16);

    ctx.fillStyle = HUD_DIM;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`${Math.round(s.speedMs)} M/S`, x - 58, top + tapeH + 32);

    const barX = x - 76;
    const barH = 140;
    const barY = cy - barH * 0.5;
    ctx.fillStyle = 'rgba(6, 12, 20, 0.5)';
    ctx.fillRect(barX, barY, 9, barH);
    ctx.strokeStyle = HUD_DIM;
    ctx.strokeRect(barX, barY, 9, barH);
    const abThresholdY = barY + barH * (1 - FLIGHT.afterburnerThreshold);
    const fillH = barH * s.throttle;
    ctx.fillStyle = s.isAfterburner ? HUD_AMBER : mainColor;
    ctx.fillRect(barX + 1, barY + barH - fillH, 7, fillH);
    ctx.strokeStyle = HUD_AMBER;
    ctx.beginPath(); ctx.moveTo(barX - 3, abThresholdY); ctx.lineTo(barX + 12, abThresholdY); ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = s.isAfterburner ? HUD_AMBER : mainColor;
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(s.isAfterburner ? 'AB' : 'THR', barX + 4, barY - 10);
    ctx.fillText(`${Math.round(s.throttle * 100)}%`, barX + 4, barY + barH + 12);
    ctx.restore();
  }

  drawAltitudeBlock(ctx, x, cy, s, mainColor) {
    const tapeH = 210;
    const top = cy - tapeH * 0.5;
    const pxPerM = 0.35;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 20, 0.34)';
    ctx.fillRect(x - 8, top, 66, tapeH);
    ctx.strokeStyle = HUD_DIM;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 8, top); ctx.lineTo(x - 8, top + tapeH);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 8, top, 66, tapeH);
    ctx.clip();
    ctx.strokeStyle = mainColor;
    ctx.fillStyle = mainColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const minAlt = Math.max(0, Math.floor((s.altitudeM - 360) / 100) * 100);
    const maxAlt = Math.ceil((s.altitudeM + 360) / 100) * 100;
    for (let a = minAlt; a <= maxAlt; a += 100) {
      const ty = cy - (a - s.altitudeM) * pxPerM;
      ctx.beginPath(); ctx.moveTo(x - 8, ty); ctx.lineTo(x, ty); ctx.stroke();
      ctx.fillText(String(a), x + 5, ty);
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(8, 16, 26, 0.88)';
    ctx.fillRect(x - 10, cy - 15, 76, 30);
    ctx.strokeStyle = s.isLowAltitude ? HUD_RED : mainColor;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x - 10, cy - 15, 76, 30);
    ctx.fillStyle = s.isLowAltitude ? HUD_RED : mainColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(String(Math.round(s.altitudeM)), x - 2, cy - 1);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = HUD_DIM;
    ctx.fillText('ALT M', x - 8, top - 10);

    const vsiSign = s.verticalSpeedMs >= 0 ? '+' : '';
    ctx.fillStyle = mainColor;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`VS ${vsiSign}${Math.round(s.verticalSpeedMs)}`, x - 8, top + tapeH + 16);
    ctx.fillText(`G  ${s.gLoad.toFixed(1)}`, x - 8, top + tapeH + 32);
    ctx.fillStyle = HUD_DIM;
    ctx.fillText(`AGL ${Math.round(s.aglM)}m`, x - 8, top + tapeH + 48);
    ctx.restore();
  }

  drawRadar(ctx, cx, cy, r, s, jetPos, gateMarkers, combat) {
    const rangeM = 3800;
    const headingRad = (s.headingDeg * Math.PI) / 180;
    const sinH = Math.sin(headingRad);
    const cosH = Math.cos(headingRad);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 16, 22, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(103, 242, 200, 0.55)';
    ctx.stroke();
    ctx.clip();

    ctx.strokeStyle = 'rgba(103, 242, 200, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.33, 0, Math.PI * 2);
    ctx.arc(cx, cy, r * 0.66, 0, Math.PI * 2);
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.radarSweep);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    grad.addColorStop(0, 'rgba(103, 242, 200, 0.25)');
    grad.addColorStop(1, 'rgba(103, 242, 200, 0.02)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, -0.45, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(103, 242, 200, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r, 0); ctx.stroke();
    ctx.restore();

    const project = (wx, wz, clampEdge = false) => {
      const dx = wx - jetPos.x;
      const dz = wz - jetPos.z;
      let fwd = dx * sinH - dz * cosH;
      let right = dx * cosH + dz * sinH;
      let px = (right / rangeM) * r;
      let py = -(fwd / rangeM) * r;
      if (clampEdge) {
        const len = Math.hypot(px, py);
        if (len > r - 6) {
          px = (px / len) * (r - 6);
          py = (py / len) * (r - 6);
        }
      }
      return { x: cx + px, y: cy + py };
    };

    ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const z of WORLD.zones) {
      const p = project(z.x, z.z);
      ctx.fillStyle = z.color;
      ctx.globalAlpha = 0.26;
      ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = '#dbe7f3';
      ctx.fillText(z.label, p.x, p.y);
    }
    ctx.globalAlpha = 1.0;

    if (gateMarkers) {
      ctx.fillStyle = 'rgba(255, 174, 66, 0.75)';
      for (const g of gateMarkers) {
        const p = project(g.x, g.z);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-2, -2, 4, 4);
        ctx.restore();
      }
    }

    // Combat radar blips (enemies = red diamonds, active missiles = pulsing white/orange dots)
    if (combat) {
      for (const e of combat.enemies) {
        if (!e.alive) continue;
        const p = project(e.pos.x, e.pos.z, true);
        ctx.fillStyle = e === combat.weapons.lockTarget ? '#ffffff' : e.isAce ? '#ff2a2a' : HUD_RED;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();
      }
      for (const m of combat.weapons.missiles) {
        const p = project(m.pos.x, m.pos.z, true);
        ctx.fillStyle = m.owner === 'enemy' ? '#ffeb3b' : '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Own jet chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5.5);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.lineTo(cx, cy + 1.5);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    const nX = cx + Math.sin(-headingRad) * (r + 10);
    const nY = cy - Math.cos(-headingRad) * (r + 10);
    ctx.fillStyle = HUD_AMBER;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('N', nX, nY);

    ctx.fillStyle = HUD_PRIMARY;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`${s.zoneLabel} · 3.8KM`, cx, cy + r + 18);
  }

  drawStatusBlock(ctx, rightX, bottomY, s, combat) {
    const boxW = 204;
    const boxH = 122;
    const leftX = rightX - boxW;
    const topY = bottomY - boxH;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 14, 22, 0.66)';
    ctx.fillRect(leftX, topY, boxW, boxH);
    ctx.strokeStyle = 'rgba(103, 242, 200, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(leftX, topY, boxW, boxH);

    const hpRatio = Math.max(0, Math.min(1, s.health / FLIGHT.maxHealth));
    const hpColor = hpRatio > 0.5 ? HUD_PRIMARY : hpRatio > 0.25 ? HUD_AMBER : HUD_RED;
    ctx.fillStyle = HUD_DIM;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('AIRFRAME INTEGRITY', leftX + 12, topY + 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = hpColor;
    ctx.fillText(`${Math.round(s.health)}%`, rightX - 12, topY + 10);

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(leftX + 12, topY + 26, boxW - 24, 8);
    ctx.fillStyle = hpColor;
    ctx.fillRect(leftX + 12, topY + 26, (boxW - 24) * hpRatio, 8);

    const rowY = topY + 46;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = HUD_DIM;
    ctx.fillText('GUN [SPC]', leftX + 12, rowY);
    ctx.fillText('MSL [F]', leftX + 12, rowY + 18);
    ctx.fillText('FLR [X]', leftX + 12, rowY + 36);
    ctx.fillText('KILLS', leftX + 12, rowY + 54);

    ctx.textAlign = 'right';
    ctx.fillStyle = s.cannonAmmo > 60 ? HUD_PRIMARY : HUD_RED;
    ctx.fillText(String(s.cannonAmmo).padStart(3, '0'), rightX - 12, rowY);
    ctx.fillStyle = s.missileAmmo > 0 ? HUD_AMBER : HUD_RED;
    ctx.fillText(`${s.missileAmmo} / ${FLIGHT.missileMaxAmmo}`, rightX - 12, rowY + 18);
    ctx.fillStyle = s.flareAmmo > 0 ? HUD_PRIMARY : HUD_RED;
    ctx.fillText(`${s.flareAmmo} / ${FLIGHT.flareMaxAmmo}`, rightX - 12, rowY + 36);
    ctx.fillStyle = HUD_AMBER;
    ctx.fillText(combat ? String(combat.enemyMgr.totalKills) : '0', rightX - 12, rowY + 54);
    ctx.restore();
  }

  drawWarnings(ctx, cx, cy, s, timeSec, combat) {
    const blinkOn = Math.floor(timeSec * 7.5) % 2 === 0;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (combat && combat.weapons.incomingMissile && blinkOn) {
      ctx.fillStyle = HUD_RED;
      ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText('▲ MISSILE ALERT — FLARE [X] ▲', cx, 98);
    }

    if (s.isStalling && blinkOn) {
      ctx.fillStyle = HUD_RED;
      ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText('STALL — PUSH NOSE DOWN', cx, cy + 128);
    } else if (s.isStallWarning && blinkOn) {
      ctx.fillStyle = HUD_AMBER;
      ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText('LOW AIRSPEED', cx, cy + 128);
    }

    if (s.isLowAltitude && blinkOn) {
      ctx.fillStyle = HUD_RED;
      ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText('PULL UP', cx, cy + 154);
    } else if (s.outOfBounds) {
      ctx.fillStyle = HUD_AMBER;
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText('RETURNING TO AIRSPACE', cx, cy + 154);
    }

    ctx.restore();
  }
}
