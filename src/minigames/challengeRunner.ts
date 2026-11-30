import { soundEngine } from '../audio/soundEngine';
import { GAME_MASTER_LEO } from '../data/familyAvatars';
import { InputManager } from '../engine/input';
import { drawBadgeIcon, drawPortrait } from '../engine/pixelRenderer';
import {
  BadgeDef,
  ChallengeConfig,
  ChallengeMistake,
  ChallengeProgress,
  FamilyMember,
  FamilyTeamMembers,
  NpcEntity,
  SingleChallengeConfig,
} from '../types';
import { CategorySortGame } from './categorySortGame';
import {
  drawFittedSingleLine,
  drawFittedWrappedText,
  drawPanelBox,
  drawRoundRectPath,
  drawSpotlightBeam,
  drawStarPath,
  drawWrappedText,
  formatFrenchText,
  MG_H,
  MG_W,
  MiniGameInstance,
} from './common';
import { IntruderHuntGame } from './intruderHuntGame';
import { OrderPuzzleGame } from './orderPuzzleGame';
import { PairMatchGame } from './pairMatchGame';
import { QuizRiddleGame } from './quizRiddleGame';

type RunnerPhase =
  | 'vs_splash'
  | 'brief'
  | 'playing'
  | 'boss_intermission'
  | 'won'
  | 'lost';

interface ConfettiBit {
  x: number;
  y: number;
  vy: number;
  vx: number;
  w: number;
  h: number;
  color: string;
  phase: number;
}

const CONFETTI_COLORS = ['#ffe066', '#ff6b8b', '#57e389', '#66c2ff', '#c285ff', '#ff9b42'];

function getKindTag(kind: SingleChallengeConfig['kind']): { label: string; color: string } {
  switch (kind) {
    case 'quiz':
      return { label: '? QUIZ', color: '#2e6bb8' };
    case 'riddle_word':
      return { label: '❖ ÉNIGMES', color: '#8f3b5b' };
    case 'order_puzzle':
      return { label: '⇅ MISE EN ORDRE', color: '#b56c2a' };
    case 'pair_match':
      return { label: '∞ ASSOCIATIONS', color: '#2d7d63' };
    case 'intruder_hunt':
      return { label: '✦ L’INTRUS', color: '#7a3f99' };
    case 'category_sort':
      return { label: '▤ TRI D’EXPERT', color: '#2d6e7e' };
  }
}

function isCalmReflectionKind(kind: SingleChallengeConfig['kind']): boolean {
  return (
    kind === 'quiz' ||
    kind === 'riddle_word' ||
    kind === 'order_puzzle' ||
    kind === 'pair_match' ||
    kind === 'intruder_hunt' ||
    kind === 'category_sort'
  );
}

export class ChallengeRunner {
  private phase: RunnerPhase = 'vs_splash';
  private timer = 0;
  private bossPhaseIdx = 0;
  private savedStepIndex = 0;
  private currentMini: MiniGameInstance | null = null;
  private loseCursor = 0; // 0 = Réessayer, 1 = Quitter
  private done: 'active' | 'won' | 'aborted' = 'active';
  private isBoss: boolean;
  private confetti: ConfettiBit[] = [];
  private jokerUsed = false;
  private jokerConfirmOpen = false;
  private jokerConfirmCursor = 0; // 0 = Oui, aide-moi maintenant !, 1 = Garder pour plus tard
  private jokerToast = '';
  private jokerToastTimer = 0;

  constructor(
    private challenger: NpcEntity,
    private badge: BadgeDef,
    private pair: FamilyTeamMembers,
    private leaderIndex: 0 | 1,
    private config: ChallengeConfig,
    private onAttemptIncrement: () => void,
    private onChallengeLost?: (mistakes: ChallengeMistake[]) => void,
    private loseHelperTip?: { helperName: string; speechLine: string },
    initialProgress?: ChallengeProgress,
    private onProgressUpdate?: (progress: ChallengeProgress) => void
  ) {
    this.isBoss = config.kind === 'boss_gauntlet';
    if (initialProgress) {
      if (config.kind === 'boss_gauntlet') {
        this.bossPhaseIdx = Math.max(
          0,
          Math.min(Math.floor(initialProgress.bossPhaseIdx), config.phases.length - 1)
        );
      }
      this.savedStepIndex = Math.max(0, Math.floor(initialProgress.stepIndex));
    }
    soundEngine.playBgm(this.isBoss ? 'boss' : 'battle');
    soundEngine.playBossHit();
    this.onAttemptIncrement();
    this.initConfetti();
  }

  private initConfetti(): void {
    this.confetti = Array.from({ length: 34 }, (_, i) => ({
      x: (i * 37 + 11) % MG_W,
      y: -((i * 29) % MG_H),
      vy: 36 + (i % 5) * 14,
      vx: ((i % 3) - 1) * 14,
      w: 4 + (i % 3),
      h: 2.5 + (i % 2),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      phase: i * 0.7,
    }));
  }

  private getLeader(): FamilyMember {
    return this.pair[this.leaderIndex];
  }

  private getActiveSingleConfig(): SingleChallengeConfig {
    if (this.config.kind === 'boss_gauntlet') {
      return this.config.phases[this.bossPhaseIdx].challenge;
    }
    return this.config;
  }

  private instantiateMiniGame(cfg: SingleChallengeConfig, startStep = 0): MiniGameInstance {
    switch (cfg.kind) {
      case 'quiz':
      case 'riddle_word':
        return new QuizRiddleGame(cfg, this.getLeader(), this.challenger, startStep);
      case 'order_puzzle':
        return new OrderPuzzleGame(cfg, startStep);
      case 'pair_match':
        return new PairMatchGame(cfg, startStep);
      case 'intruder_hunt':
        return new IntruderHuntGame(cfg, startStep);
      case 'category_sort':
        return new CategorySortGame(cfg, startStep);
    }
  }

  private hasSavedCheckpoint(): boolean {
    return this.bossPhaseIdx > 0 || this.savedStepIndex > 0;
  }

  private formatCheckpointLabel(): string {
    if (this.config.kind === 'boss_gauntlet') {
      if (this.savedStepIndex > 0) {
        return `✓ Reprise : Acte ${this.bossPhaseIdx + 1}/3 • Étape ${this.savedStepIndex + 1}`;
      }
      return `✓ Reprise : Acte ${this.bossPhaseIdx + 1}/3`;
    }
    return `✓ Reprise : Étape ${this.savedStepIndex + 1}`;
  }

  private getJokerButtonRect() {
    return { x: MG_W - 72, y: 2, w: 66, h: 13.5 };
  }

  private getJokerConfirmButtonRects() {
    return {
      confirm: { x: 40, y: 158, w: 176, h: 28 },
      cancel: { x: 226, y: 158, w: 118, h: 28 },
    };
  }

  private tryTriggerJoker(): boolean {
    if (this.jokerUsed || !this.currentMini?.useJoker) return false;
    const msg = this.currentMini.useJoker();
    if (!msg) return false;
    this.jokerUsed = true;
    this.jokerConfirmOpen = false;
    this.jokerToast = msg;
    this.jokerToastTimer = 2.8;
    soundEngine.playConfirm();
    return true;
  }

  update(dt: number, input: InputManager): void {
    this.timer += dt;
    if (this.jokerToastTimer > 0) {
      this.jokerToastTimer = Math.max(0, this.jokerToastTimer - dt);
    }

    if (this.phase === 'vs_splash') {
      const tap = input.consumeTap();
      if (this.timer >= 1.6 || input.justPressed('a') || tap) {
        this.phase = 'brief';
        this.timer = 0;
      }
      return;
    }

    if (this.phase === 'brief') {
      const tap = input.consumeTap();
      if (input.justPressed('a') || tap) {
        soundEngine.playConfirm();
        this.currentMini = this.instantiateMiniGame(
          this.getActiveSingleConfig(),
          this.savedStepIndex
        );
        this.phase = 'playing';
        this.timer = 0;
      } else if (input.justPressed('b')) {
        soundEngine.playCancel();
        this.done = 'aborted';
      }
      return;
    }

    if (this.phase === 'playing' && this.currentMini) {
      // Handle Léo Joker confirmation modal when open
      if (this.jokerConfirmOpen) {
        if (
          input.justPressed('left') ||
          input.justPressed('right') ||
          input.justPressed('up') ||
          input.justPressed('down')
        ) {
          this.jokerConfirmCursor = this.jokerConfirmCursor === 0 ? 1 : 0;
          soundEngine.playSelect();
        }
        const tap = input.consumeTap();
        if (tap) {
          const btns = this.getJokerConfirmButtonRects();
          const inRect = (r: { x: number; y: number; w: number; h: number }) =>
            tap.x >= r.x && tap.x <= r.x + r.w && tap.y >= r.y && tap.y <= r.y + r.h;
          if (inRect(btns.confirm)) {
            this.tryTriggerJoker();
          } else if (inRect(btns.cancel)) {
            soundEngine.playCancel();
            this.jokerConfirmOpen = false;
          }
          return;
        }
        if (input.justPressed('a')) {
          if (this.jokerConfirmCursor === 0) {
            this.tryTriggerJoker();
          } else {
            soundEngine.playCancel();
            this.jokerConfirmOpen = false;
          }
        } else if (input.justPressed('b') || input.justPressed('menu')) {
          soundEngine.playCancel();
          this.jokerConfirmOpen = false;
        }
        return;
      }

      // Allow clicking/tapping the far-right golden "★ Joker Léo" pill (generous touch hitbox)
      if (!this.jokerUsed) {
        const peek = input.peekTap();
        if (peek && peek.x >= MG_W - 76 && peek.x <= MG_W && peek.y >= 0 && peek.y <= 25) {
          input.consumeTap();
          soundEngine.playSelect();
          this.jokerConfirmOpen = true;
          this.jokerConfirmCursor = 0;
          return;
        }
      }
      this.currentMini.update(dt, input);
      const res = this.currentMini.getResult();
      if (res === 'won') {
        if (
          this.config.kind === 'boss_gauntlet' &&
          this.bossPhaseIdx < this.config.phases.length - 1
        ) {
          soundEngine.playBossHit();
          this.bossPhaseIdx++;
          this.savedStepIndex = 0;
          this.onProgressUpdate?.({ bossPhaseIdx: this.bossPhaseIdx, stepIndex: 0 });
          this.phase = 'boss_intermission';
          this.timer = 0;
        } else {
          soundEngine.playBadgeFanfare();
          this.phase = 'won';
          this.timer = 0;
        }
      } else if (res === 'lost') {
        soundEngine.playDefeat();
        const completed = this.currentMini.getCompletedSteps?.() ?? 0;
        if (completed > this.savedStepIndex) {
          this.savedStepIndex = completed;
        }
        if (this.hasSavedCheckpoint()) {
          this.onProgressUpdate?.({
            bossPhaseIdx: this.bossPhaseIdx,
            stepIndex: this.savedStepIndex,
          });
        }
        const recordedMistakes = this.currentMini.getMistakes?.() ?? [];
        this.onChallengeLost?.(recordedMistakes);
        this.phase = 'lost';
        this.loseCursor = 0;
        this.timer = 0;
      }
      return;
    }

    if (this.phase === 'boss_intermission') {
      const tap = input.consumeTap();
      if (input.justPressed('a') || tap) {
        soundEngine.playConfirm();
        this.currentMini = this.instantiateMiniGame(
          this.getActiveSingleConfig(),
          this.savedStepIndex
        );
        this.phase = 'playing';
        this.timer = 0;
      }
      return;
    }

    if (this.phase === 'won') {
      for (const c of this.confetti) {
        c.y += c.vy * dt;
        c.x += (c.vx + Math.sin(this.timer * 3 + c.phase) * 14) * dt;
        if (c.y > MG_H + 8) {
          c.y = -6;
          c.x = ((c.x % MG_W) + MG_W) % MG_W;
        }
      }
      const tap = input.consumeTap();
      if (this.timer >= 0.6 && (input.justPressed('a') || input.justPressed('b') || tap)) {
        soundEngine.playConfirm();
        this.done = 'won';
      }
      return;
    }

    if (this.phase === 'lost') {
      if (
        input.justPressed('left') ||
        input.justPressed('right') ||
        input.justPressed('up') ||
        input.justPressed('down')
      ) {
        this.loseCursor = this.loseCursor === 0 ? 1 : 0;
        soundEngine.playSelect();
      }
      const tap = input.consumeTap();
      if (tap) {
        if (tap.x < MG_W / 2 && tap.y > 165) {
          this.retry();
        } else if (tap.x >= MG_W / 2 && tap.y > 165) {
          soundEngine.playCancel();
          this.done = 'aborted';
        }
        return;
      }
      if (input.justPressed('a')) {
        if (this.loseCursor === 0) {
          this.retry();
        } else {
          soundEngine.playCancel();
          this.done = 'aborted';
        }
      } else if (input.justPressed('b')) {
        soundEngine.playCancel();
        this.done = 'aborted';
      }
    }
  }

  private retry(): void {
    soundEngine.playConfirm();
    this.onAttemptIncrement();
    this.jokerUsed = false;
    this.jokerConfirmOpen = false;
    this.jokerConfirmCursor = 0;
    this.jokerToast = '';
    this.jokerToastTimer = 0;
    this.currentMini = this.instantiateMiniGame(
      this.getActiveSingleConfig(),
      this.savedStepIndex
    );
    this.phase = 'playing';
    this.timer = 0;
  }

  private drawBossGems(ctx: CanvasRenderingContext2D, startX: number, y: number): void {
    for (let i = 0; i < 3; i++) {
      const gx = startX + i * 24;
      const active = i >= this.bossPhaseIdx;
      const pulse = active ? 0.5 + 0.5 * Math.sin(this.timer * 5 + i) : 0;

      if (active) {
        ctx.fillStyle = `rgba(255, 84, 112, ${0.24 + pulse * 0.22})`;
        ctx.beginPath();
        ctx.arc(gx + 8, y + 6, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // Faceted diamond gem
      ctx.fillStyle = active ? '#ff3b5c' : '#2f354d';
      ctx.beginPath();
      ctx.moveTo(gx + 8, y);
      ctx.lineTo(gx + 16, y + 6);
      ctx.lineTo(gx + 8, y + 12);
      ctx.lineTo(gx, y + 6);
      ctx.fill();

      ctx.strokeStyle = active ? '#ffe27a' : '#4a5270';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (active) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.fillRect(gx + 6, y + 3, 2.5, 2.5);
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.phase === 'playing' && this.currentMini) {
      this.currentMini.render(ctx);

      // Bright golden "★ Joker Léo" pill on far right of HUD (zero overlap with title or statText)
      const jr = this.getJokerButtonRect();
      ctx.save();
      if (!this.jokerUsed) {
        const pulse = 0.72 + 0.28 * Math.sin(this.timer * 4.5);
        ctx.fillStyle = `rgba(255, 224, 102, ${(0.36 * pulse).toFixed(2)})`;
        drawRoundRectPath(ctx, jr.x - 1.5, jr.y - 1.2, jr.w + 3, jr.h + 2.4, 8);
        ctx.fill();
        const jGrad = ctx.createLinearGradient(0, jr.y, 0, jr.y + jr.h);
        jGrad.addColorStop(0, '#ffe47a');
        jGrad.addColorStop(1, '#d69728');
        ctx.fillStyle = jGrad;
        drawRoundRectPath(ctx, jr.x, jr.y, jr.w, jr.h, 6.8);
        ctx.fill();
        ctx.strokeStyle = '#fff7cc';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#1a1104';
        ctx.font = 'bold 7.1px system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★ Joker Léo', jr.x + jr.w / 2, jr.y + jr.h / 2 + 0.3);
      } else {
        ctx.fillStyle = 'rgba(20, 26, 44, 0.85)';
        drawRoundRectPath(ctx, jr.x, jr.y, jr.w, jr.h, 6.8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 148, 188, 0.42)';
        ctx.lineWidth = 0.75;
        ctx.stroke();
        ctx.fillStyle = '#8b99bd';
        ctx.font = 'bold 6.5px system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓ Joker utilisé', jr.x + jr.w / 2, jr.y + jr.h / 2 + 0.3);
      }

      // Brief golden banner when Léo's Joker activates
      if (this.jokerToastTimer > 0 && this.jokerToast) {
        const alpha = Math.min(1, this.jokerToastTimer * 2.2);
        ctx.globalAlpha = alpha;
        const text = `★ Léo : ${this.jokerToast}`;
        ctx.font = 'bold 7.6px system-ui, -apple-system, "Segoe UI", sans-serif';
        const tw = Math.min(MG_W - 24, Math.ceil(ctx.measureText(text).width) + 20);
        const tx = Math.floor((MG_W - tw) / 2);
        ctx.fillStyle = 'rgba(20, 18, 36, 0.94)';
        drawRoundRectPath(ctx, tx, 27, tw, 15, 7.5);
        ctx.fill();
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#fff2b2';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, MG_W / 2, 34.8);
        ctx.globalAlpha = 1;
      }

      // Léo Joker confirmation modal
      if (this.jokerConfirmOpen) {
        ctx.fillStyle = 'rgba(8, 10, 22, 0.78)';
        ctx.fillRect(0, 0, MG_W, MG_H);

        drawPanelBox(ctx, 24, 40, MG_W - 48, 160, '#181e36', '#f4c542');

        // Léo portrait on the left
        const lx = 38;
        const ly = 56;
        const lSize = 62;
        ctx.fillStyle = '#0e1324';
        drawRoundRectPath(ctx, lx - 3, ly - 3, lSize + 6, lSize + 6, 5);
        ctx.fill();
        drawPortrait(
          ctx,
          GAME_MASTER_LEO.appearance,
          GAME_MASTER_LEO.portrait,
          lx,
          ly,
          lSize,
          GAME_MASTER_LEO.customPortraitUrl
        );
        ctx.strokeStyle = '#f4ce76';
        ctx.lineWidth = 1.6;
        drawRoundRectPath(ctx, lx - 2.5, ly - 2.5, lSize + 5, lSize + 5, 4.5);
        ctx.stroke();

        // Nameplate under Léo
        ctx.fillStyle = '#241838';
        drawRoundRectPath(ctx, lx - 4, ly + lSize + 5, lSize + 8, 14, 7);
        ctx.fill();
        ctx.strokeStyle = 'rgba(244, 206, 118, 0.75)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.fillStyle = '#ffe999';
        drawFittedSingleLine(ctx, 'Léo • Maître du Jeu', lx + lSize / 2, ly + lSize + 12.2, lSize + 2, {
          preferredSize: 6.4,
          minSize: 5.2,
          weight: 'bold',
          align: 'center',
          baseline: 'middle',
        });

        // Speech bubble from Léo
        const bx = 116;
        const by = 54;
        const bw = 230;
        const bh = 86;
        ctx.fillStyle = '#fbf6ea';
        drawRoundRectPath(ctx, bx, by, bw, bh, 8);
        ctx.fill();
        ctx.strokeStyle = '#d9ae54';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bx + 1, by + 26);
        ctx.lineTo(bx - 9, by + 33);
        ctx.lineTo(bx + 1, by + 40);
        ctx.closePath();
        ctx.fillStyle = '#fbf6ea';
        ctx.fill();
        ctx.strokeStyle = '#d9ae54';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, by + 26);
        ctx.lineTo(bx - 9, by + 33);
        ctx.lineTo(bx, by + 40);
        ctx.stroke();

        ctx.fillStyle = '#1b2238';
        drawFittedWrappedText(
          ctx,
          '« Attention, je ne peux t’aider qu’une seule fois pour ce défi : utilise mon indice à bon escient ! »',
          bx + 12,
          by + 10,
          bw - 24,
          bh - 20,
          {
            preferredSize: 9.2,
            minSize: 7.0,
            weight: '600',
            lineHeightRatio: 1.32,
            verticalCenter: true,
          }
        );

        // Two tactile buttons: Confirm / Cancel
        const btns = this.getJokerConfirmButtonRects();
        const confirmSel = this.jokerConfirmCursor === 0;
        const cancelSel = this.jokerConfirmCursor === 1;

        drawPanelBox(
          ctx,
          btns.confirm.x,
          btns.confirm.y,
          btns.confirm.w,
          btns.confirm.h,
          confirmSel ? '#2b8a4e' : '#24304a',
          confirmSel ? '#ffe066' : '#586485'
        );
        drawPanelBox(
          ctx,
          btns.cancel.x,
          btns.cancel.y,
          btns.cancel.w,
          btns.cancel.h,
          cancelSel ? '#6e3244' : '#242a40',
          cancelSel ? '#ffe066' : '#586485'
        );

        ctx.fillStyle = '#ffffff';
        drawFittedSingleLine(
          ctx,
          confirmSel ? '▶ Oui, aide-moi maintenant !' : 'Oui, aide-moi maintenant !',
          btns.confirm.x + btns.confirm.w / 2,
          btns.confirm.y + btns.confirm.h / 2,
          btns.confirm.w - 10,
          {
            preferredSize: 8.4,
            minSize: 6.4,
            weight: 'bold',
            align: 'center',
            baseline: 'middle',
          }
        );
        drawFittedSingleLine(
          ctx,
          cancelSel ? '▶ Pas encore' : 'Pas encore',
          btns.cancel.x + btns.cancel.w / 2,
          btns.cancel.y + btns.cancel.h / 2,
          btns.cancel.w - 10,
          {
            preferredSize: 8.4,
            minSize: 6.4,
            weight: 'bold',
            align: 'center',
            baseline: 'middle',
          }
        );
      }
      ctx.restore();
      return;
    }

    if (this.phase === 'vs_splash') {
      // Dramatic Electric VS Splash!
      const bg = ctx.createLinearGradient(0, 0, MG_W, MG_H);
      bg.addColorStop(0, this.isBoss ? '#1f0814' : '#0b122b');
      bg.addColorStop(1, this.isBoss ? '#330c1e' : '#16254f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, MG_W, MG_H);

      // Animated diagonal/horizontal electric speedlines!
      for (let i = 0; i < 16; i++) {
        const y = 60 + ((i * 7.4) % 118);
        const speed = 260 + (i % 4) * 90;
        const len = 40 + (i % 5) * 18;
        const x = ((this.timer * speed + i * 73) % (MG_W + len)) - len;
        ctx.fillStyle =
          i % 3 === 0 ? 'rgba(255, 232, 130, 0.28)' : 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(x, y, len, 1.5);
      }

      // Dual-tone central clash band
      const bandGrad = ctx.createLinearGradient(0, 58, MG_W, 180);
      bandGrad.addColorStop(0, '#1e428f');
      bandGrad.addColorStop(0.5, this.isBoss ? '#8f1932' : '#2d3b78');
      bandGrad.addColorStop(1, this.isBoss ? '#5e1024' : '#6e2845');
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, 60, MG_W, 118);

      // Diagonal lightning divider slash in middle
      ctx.fillStyle = 'rgba(255, 224, 102, 0.25)';
      ctx.beginPath();
      ctx.moveTo(MG_W / 2 + 24, 60);
      ctx.lineTo(MG_W / 2 + 34, 60);
      ctx.lineTo(MG_W / 2 - 24, 178);
      ctx.lineTo(MG_W / 2 - 34, 178);
      ctx.fill();

      // Glowing golden top & bottom band borders
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(0, 58, MG_W, 3);
      ctx.fillRect(0, 177, MG_W, 3);

      // Smooth ease-out slide for portraits
      const rawSlide = Math.min(1, this.timer * 3.4);
      const slide = 1 - Math.pow(1 - rawSlide, 3);
      const leftX = Math.round(-68 + slide * 94);
      const rightX = Math.round(MG_W + 20 - slide * 116);

      // Crisp golden portrait frames for duo or trio
      if (this.pair.length >= 3) {
        const [mA, mB, mC] = this.pair;
        const pW = 32;
        const positions = [
          { x: leftX - 4, y: 84, m: mA },
          { x: leftX + 32, y: 80, m: mB },
          { x: leftX + 68, y: 84, m: mC },
        ];
        for (const p of positions) {
          ctx.fillStyle = '#0e1326';
          ctx.fillRect(p.x - 1.5, p.y - 1.5, pW + 3, pW + 3);
          ctx.strokeStyle = '#66c2ff';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(p.x - 1, p.y - 1, pW + 2, pW + 2);
          drawPortrait(ctx, p.m.appearance, p.m.portrait, p.x, p.y, pW, p.m.customPortraitUrl);
        }
      } else {
        ctx.fillStyle = '#0e1326';
        ctx.fillRect(leftX - 2, 80, 52, 52);
        ctx.strokeStyle = '#66c2ff';
        ctx.lineWidth = 2;
        ctx.strokeRect(leftX - 1.5, 80.5, 51, 51);
        drawPortrait(
          ctx,
          this.pair[0].appearance,
          this.pair[0].portrait,
          leftX,
          82,
          48,
          this.pair[0].customPortraitUrl
        );

        ctx.fillStyle = '#0e1326';
        ctx.fillRect(leftX + 54, 90, 44, 44);
        ctx.strokeStyle = '#66c2ff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(leftX + 54.5, 90.5, 43, 43);
        drawPortrait(
          ctx,
          this.pair[1].appearance,
          this.pair[1].portrait,
          leftX + 56,
          92,
          40,
          this.pair[1].customPortraitUrl
        );
      }

      // Team nameplate
      const teamLabel =
        this.pair.length >= 3
          ? `${this.pair[0].name}, ${this.pair[1].name} & ${this.pair[2].name}`
          : `${this.pair[0].name} & ${this.pair[1].name}`;
      ctx.fillStyle = 'rgba(10, 14, 28, 0.85)';
      drawRoundRectPath(ctx, leftX - 4, 138, 108, 15, 3);
      ctx.fill();
      ctx.fillStyle = '#d8ebff';
      drawFittedSingleLine(ctx, teamLabel, leftX + 50, 145.5, 102, {
        preferredSize: this.pair.length >= 3 ? 7.0 : 8,
        minSize: 5.4,
        weight: 'bold',
        family: 'sans-serif',
        align: 'center',
        baseline: 'middle',
      });

      // Crisp framed Challenger portrait
      ctx.fillStyle = '#0e1326';
      ctx.fillRect(rightX - 3, 76, 62, 62);
      ctx.strokeStyle = this.isBoss ? '#ffd94d' : '#ff7b8a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rightX - 2.5, 76.5, 61, 61);
      drawPortrait(
        ctx,
        this.challenger.appearance,
        this.challenger.portrait,
        rightX,
        79,
        56,
        this.challenger.customPortraitUrl
      );

      ctx.fillStyle = 'rgba(10, 14, 28, 0.85)';
      drawRoundRectPath(ctx, rightX - 18, 142, 92, 15, 3);
      ctx.fill();
      ctx.fillStyle = '#ffe58f';
      drawFittedSingleLine(ctx, this.challenger.name, rightX + 28, 149.5, 86, {
        preferredSize: 8,
        minSize: 5.6,
        weight: 'bold',
        family: 'sans-serif',
        align: 'center',
        baseline: 'middle',
      });

      // Pulsing electric VS medallion in center!
      const vsPulse = 1 + Math.sin(this.timer * 14) * 0.08;
      ctx.fillStyle = 'rgba(255, 224, 102, 0.28)';
      ctx.beginPath();
      ctx.arc(MG_W / 2, 118, Math.round(24 * vsPulse), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14192e';
      ctx.beginPath();
      ctx.arc(MG_W / 2, 118, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Radiating tiny star sparks around VS
      for (let k = 0; k < 4; k++) {
        const a = this.timer * 4 + (k * Math.PI) / 2;
        ctx.fillStyle = '#fff5b8';
        drawStarPath(ctx, MG_W / 2 + Math.cos(a) * 26, 118 + Math.sin(a) * 26, 4, 1.5, 4, a);
        ctx.fill();
      }

      ctx.fillStyle = '#ffe27a';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', MG_W / 2, 119);

      // Top Header Banner
      ctx.fillStyle = this.isBoss ? '#ffd94d' : '#ffffff';
      drawFittedSingleLine(
        ctx,
        this.isBoss
          ? `★ BOSS FINAL : ${this.challenger.name.toUpperCase()} ★`
          : `DÉFI : ${this.challenger.name.toUpperCase()}`,
        MG_W / 2,
        30,
        MG_W - 20,
        {
          preferredSize: 12,
          minSize: 8.2,
          weight: 'bold',
          family: 'sans-serif',
          align: 'center',
          baseline: 'middle',
        }
      );

      // Bottom Badge Preview Pill
      ctx.fillStyle = 'rgba(18, 24, 46, 0.92)';
      drawRoundRectPath(ctx, 84, 192, 216, 34, 6);
      ctx.fill();
      ctx.strokeStyle = this.badge.rimColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawBadgeIcon(ctx, this.badge, true, 94, 199, 1);
      ctx.fillStyle = '#9aa8d4';
      ctx.font = 'bold 7.5px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatFrenchText('ENJEU DU DÉFI :'), 124, 203);
      ctx.fillStyle = '#ffe58f';
      drawFittedSingleLine(ctx, this.badge.name, 124, 216, 168, {
        preferredSize: 9.5,
        minSize: 6.8,
        weight: 'bold',
        family: 'sans-serif',
        align: 'left',
        baseline: 'middle',
      });
      return;
    }

    if (this.phase === 'brief' || this.phase === 'boss_intermission') {
      const bg = ctx.createLinearGradient(0, 0, 0, MG_H);
      bg.addColorStop(0, this.isBoss ? '#240c18' : '#12182e');
      bg.addColorStop(1, '#0e1222');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, MG_W, MG_H);

      // Subtle overhead spotlight glow
      drawSpotlightBeam(
        ctx,
        MG_W / 2,
        0,
        MG_W / 2,
        180,
        30,
        170,
        this.isBoss ? 'rgba(255, 110, 120, 0.14)' : 'rgba(120, 180, 255, 0.12)'
      );

      const cfg = this.getActiveSingleConfig();
      const kindTag = getKindTag(cfg.kind);
      const boxTitle =
        this.config.kind === 'boss_gauntlet'
          ? `Phase ${this.bossPhaseIdx + 1}/3 — ${this.config.phases[this.bossPhaseIdx].phaseTitle}`
          : cfg.title;

      // Framed Challenger portrait
      ctx.fillStyle = '#0d101d';
      ctx.fillRect(14, 14, 52, 52);
      ctx.strokeStyle = this.isBoss ? '#ffd94d' : '#f4c542';
      ctx.lineWidth = 2;
      ctx.strokeRect(14.5, 14.5, 51, 51);
      drawPortrait(
        ctx,
        this.challenger.appearance,
        this.challenger.portrait,
        16,
        16,
        48,
        this.challenger.customPortraitUrl
      );

      ctx.fillStyle = '#ffe27a';
      drawFittedSingleLine(ctx, this.challenger.name, 76, 28, 260, {
        preferredSize: 12,
        minSize: 8.5,
        weight: 'bold',
        family: 'sans-serif',
        align: 'left',
        baseline: 'middle',
      });

      // Badge preview in top right
      drawBadgeIcon(ctx, this.badge, true, MG_W - 38, 24, 1);

      if (this.config.kind === 'boss_gauntlet') {
        this.drawBossGems(ctx, 76, 43);
        const showResume = this.phase === 'brief' && this.hasSavedCheckpoint();
        if (showResume) {
          ctx.fillStyle = 'rgba(72, 214, 128, 0.22)';
          drawRoundRectPath(ctx, 156, 42, 160, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#9dffbd';
          drawFittedSingleLine(ctx, this.formatCheckpointLabel(), 236, 49.5, 152, {
            preferredSize: 7,
            minSize: 5.6,
            weight: 'bold',
            family: 'sans-serif',
            align: 'center',
            baseline: 'middle',
          });
        } else if (isCalmReflectionKind(cfg.kind)) {
          ctx.fillStyle = 'rgba(255, 226, 122, 0.16)';
          drawRoundRectPath(ctx, 156, 42, 114, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#ffe58f';
          drawFittedSingleLine(ctx, '✦ Réflexion • Sans chrono', 213, 49.5, 106, {
            preferredSize: 7,
            minSize: 5.8,
            weight: 'bold',
            family: 'sans-serif',
            align: 'center',
            baseline: 'middle',
          });
        }
      } else {
        // Challenge kind pill tag under name
        ctx.fillStyle = kindTag.color;
        drawRoundRectPath(ctx, 76, 42, 96, 15, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 7.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(kindTag.label, 124, 49.5);

        if (this.phase === 'brief' && this.hasSavedCheckpoint()) {
          ctx.fillStyle = 'rgba(72, 214, 128, 0.22)';
          drawRoundRectPath(ctx, 178, 42, 136, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#9dffbd';
          drawFittedSingleLine(ctx, this.formatCheckpointLabel(), 246, 49.5, 128, {
            preferredSize: 7,
            minSize: 5.6,
            weight: 'bold',
            family: 'sans-serif',
            align: 'center',
            baseline: 'middle',
          });
        } else if (isCalmReflectionKind(cfg.kind)) {
          ctx.fillStyle = 'rgba(255, 226, 122, 0.16)';
          drawRoundRectPath(ctx, 178, 42, 92, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#ffe58f';
          ctx.font = 'bold 7px sans-serif';
          ctx.fillText('✦ Sans chrono', 224, 49.5);
        }
      }

      // Clean inviting briefing parchment card
      drawPanelBox(ctx, 14, 74, MG_W - 28, 118, '#f8f4ea', this.isBoss ? '#d93848' : '#3a548c');

      ctx.fillStyle = '#182038';
      const boxTitleMaxW = this.config.kind === 'boss_gauntlet' ? MG_W - 146 : MG_W - 52;
      drawFittedSingleLine(ctx, boxTitle, 26, 89.5, boxTitleMaxW, {
        preferredSize: 10.5,
        minSize: 6.4,
        weight: 'bold',
        family: 'sans-serif',
        align: 'left',
        baseline: 'middle',
      });

      // Kind tag in card corner for boss phases
      if (this.config.kind === 'boss_gauntlet') {
        ctx.fillStyle = kindTag.color;
        drawRoundRectPath(ctx, MG_W - 114, 82, 90, 14, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 7px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(kindTag.label, MG_W - 69, 89);
      }

      ctx.fillStyle = 'rgba(40, 54, 94, 0.16)';
      ctx.fillRect(26, 100, MG_W - 52, 1);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '9px sans-serif';
      let nextY = 107;
      if (this.phase === 'boss_intermission' && this.config.kind === 'boss_gauntlet') {
        ctx.fillStyle = '#8f1f36';
        ctx.font = 'bold 8.5px sans-serif';
        nextY = drawWrappedText(
          ctx,
          `« ${this.config.phases[this.bossPhaseIdx].taunt} »`,
          26,
          nextY,
          MG_W - 52,
          12
        );
        nextY += 5;
      }
      ctx.fillStyle = '#242c44';
      drawFittedWrappedText(ctx, cfg.instructions, 26, nextY, MG_W - 52, Math.max(28, 186 - nextY), {
        preferredSize: 9.0,
        minSize: 6.8,
        weight: '600',
        lineHeightRatio: 1.35,
      });

      // Pulsing Start CTA button pill
      const pulse = 0.85 + 0.15 * Math.sin(this.timer * 6);
      ctx.fillStyle = `rgba(47, 158, 88, ${pulse})`;
      drawRoundRectPath(ctx, 88, 202, 208, 24, 6);
      ctx.fill();
      ctx.strokeStyle = '#9ef5b8';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatFrenchText('▶ [Espace / A] Commencer le défi !'), MG_W / 2, 214.5);
      return;
    }

    if (this.phase === 'won') {
      // Joyful Victory Celebration with Rotating Golden Sunburst & Animated Confetti!
      const bg = ctx.createLinearGradient(0, 0, 0, MG_H);
      bg.addColorStop(0, '#13203d');
      bg.addColorStop(0.55, '#1d2d52');
      bg.addColorStop(1, '#10182b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, MG_W, MG_H);

      // Rotating golden sunburst rays radiating behind the earned badge!
      const sunX = MG_W / 2;
      const sunY = 78;
      const rays = 12;
      for (let i = 0; i < rays; i++) {
        const a1 = this.timer * 0.45 + (i * Math.PI * 2) / rays;
        const a2 = a1 + Math.PI / rays;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 102, 0.12)' : 'rgba(255, 244, 180, 0.05)';
        ctx.beginPath();
        ctx.moveTo(sunX, sunY);
        ctx.lineTo(sunX + Math.cos(a1) * 230, sunY + Math.sin(a1) * 230);
        ctx.lineTo(sunX + Math.cos(a2) * 230, sunY + Math.sin(a2) * 230);
        ctx.fill();
      }

      drawPanelBox(ctx, 18, 16, MG_W - 36, MG_H - 32, 'rgba(22, 32, 58, 0.88)', '#f4c542');

      // Victory header ribbon
      ctx.fillStyle = '#ffe27a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        this.isBoss ? '★ BOSS FINAL VAINCU ! ★' : '★ VICTOIRE ! BADGE OBTENU ! ★',
        MG_W / 2,
        26
      );

      // Team celebrating on left & right of the badge!
      const cheerBob = Math.round(Math.abs(Math.sin(this.timer * 6)) * 3);
      if (this.pair.length >= 3) {
        drawPortrait(
          ctx,
          this.pair[0].appearance,
          this.pair[0].portrait,
          28,
          56 - cheerBob,
          34,
          this.pair[0].customPortraitUrl
        );
        drawPortrait(
          ctx,
          this.pair[1].appearance,
          this.pair[1].portrait,
          66,
          58 - Math.round(Math.abs(Math.cos(this.timer * 6)) * 3),
          34,
          this.pair[1].customPortraitUrl
        );
        drawPortrait(
          ctx,
          this.pair[2].appearance,
          this.pair[2].portrait,
          MG_W - 68,
          56 - cheerBob,
          34,
          this.pair[2].customPortraitUrl
        );
      } else {
        drawPortrait(
          ctx,
          this.pair[0].appearance,
          this.pair[0].portrait,
          36,
          54 - cheerBob,
          38,
          this.pair[0].customPortraitUrl
        );
        drawPortrait(
          ctx,
          this.pair[1].appearance,
          this.pair[1].portrait,
          MG_W - 74,
          54 - cheerBob,
          38,
          this.pair[1].customPortraitUrl
        );
      }

      // Glowing aura & bobbing earned badge icon!
      const badgeBob = Math.round(Math.sin(this.timer * 4.5) * 3);
      ctx.fillStyle = 'rgba(255, 224, 102, 0.25)';
      ctx.beginPath();
      ctx.arc(MG_W / 2, 74 + badgeBob, 26, 0, Math.PI * 2);
      ctx.fill();
      drawBadgeIcon(ctx, this.badge, true, MG_W / 2 - 20, 54 + badgeBob, 2);

      // Orbiting golden sparkles around badge
      for (let s = 0; s < 5; s++) {
        const sa = this.timer * 2.6 + (s * Math.PI * 2) / 5;
        ctx.fillStyle = s % 2 === 0 ? '#fff6bd' : '#79f59d';
        drawStarPath(
          ctx,
          MG_W / 2 + Math.cos(sa) * 30,
          74 + badgeBob + Math.sin(sa) * 18,
          4.2,
          1.8,
          4,
          sa * 2
        );
        ctx.fill();
      }

      // Badge Name Pill
      ctx.fillStyle = '#2a3a66';
      drawRoundRectPath(ctx, 102, 104, 180, 18, 5);
      ctx.fill();
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      drawFittedSingleLine(ctx, this.badge.name, MG_W / 2, 113.5, 168, {
        preferredSize: 10,
        minSize: 6.8,
        weight: 'bold',
        family: 'sans-serif',
        align: 'center',
        baseline: 'middle',
      });

      // Congratulatory quote
      ctx.fillStyle = '#dde6fa';
      const msg =
        this.challenger.winLines?.[0] ??
        `Bravo ${this.pair[0].name} et ${this.pair[1].name} ! Vous méritez ce badge.`;
      drawFittedWrappedText(ctx, `« ${msg} »`, 36, 130, MG_W - 72, 60, {
        preferredSize: 9.0,
        minSize: 6.8,
        weight: '500',
        lineHeightRatio: 1.3,
      });

      // Shimmering falling confetti on top!
      for (const c of this.confetti) {
        ctx.fillStyle = c.color;
        ctx.fillRect(c.x, c.y, c.w, c.h);
      }

      // Pulsing continue prompt
      const alpha = 0.65 + 0.35 * Math.sin(this.timer * 6);
      ctx.fillStyle = `rgba(121, 245, 157, ${alpha})`;
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('[Espace / A] Continuer l’aventure', MG_W / 2, 202);
      return;
    }

    if (this.phase === 'lost') {
      // Witty, Punchy Defeat Screen
      const bg = ctx.createLinearGradient(0, 0, 0, MG_H);
      bg.addColorStop(0, '#241322');
      bg.addColorStop(1, '#140c18');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, MG_W, MG_H);

      // Subtle diagonal mood stripes
      ctx.fillStyle = 'rgba(255, 84, 104, 0.05)';
      for (let x = -40; x < MG_W + 40; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 12, 0);
        ctx.lineTo(x - 36, MG_H);
        ctx.lineTo(x - 48, MG_H);
        ctx.fill();
      }

      drawPanelBox(ctx, 20, 20, MG_W - 40, 198, '#23182e', '#e05365');

      // Animated challenger reaction (gentle cheeky bob!)
      const bob = Math.round(Math.sin(this.timer * 4) * 2);
      ctx.fillStyle = '#120d1a';
      ctx.fillRect(34, 36 + bob, 52, 52);
      ctx.strokeStyle = '#ff8090';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(34.5, 36.5 + bob, 51, 51);
      drawPortrait(
        ctx,
        this.challenger.appearance,
        this.challenger.portrait,
        36,
        38 + bob,
        48,
        this.challenger.customPortraitUrl
      );

      // Cheeky speech icon above portrait
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.arc(84, 38 + bob, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1224';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 84, 38.5 + bob);

      ctx.fillStyle = '#ff8c9b';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('DÉFI MANQUÉ — PRESQUE !', 98, 38);

      // Speech card for challenger's witty taunt
      ctx.fillStyle = 'rgba(14, 10, 24, 0.65)';
      drawRoundRectPath(ctx, 98, 58, MG_W - 134, 88, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 148, 160, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f5effa';
      const taunt =
        this.challenger.loseLines?.[0] ??
        'Presque ! Prenez une grande respiration et retentez votre chance.';
      const fullLoseSpeech =
        !this.isBoss && this.loseHelperTip
          ? `« ${taunt} ${this.loseHelperTip.speechLine} »`
          : `« ${taunt} »`;
      drawFittedWrappedText(ctx, fullLoseSpeech, 106, 62, MG_W - 150, 62, {
        preferredSize: 8.4,
        minSize: 6.4,
        weight: '500',
        lineHeightRatio: 1.24,
      });

      ctx.fillStyle = '#b4a8cc';
      drawFittedSingleLine(ctx, `— ${this.challenger.name}`, 106, 134, MG_W - 150, {
        preferredSize: 8,
        minSize: 6.2,
        weight: 'bold',
        family: 'sans-serif',
        align: 'left',
        baseline: 'middle',
      });

      if (!this.isBoss && this.loseHelperTip) {
        ctx.fillStyle = '#ffd978';
        drawFittedSingleLine(
          ctx,
          `Astuce : quittez pour aller demander un indice à ${this.loseHelperTip.helperName} !`,
          MG_W / 2,
          156,
          MG_W - 56,
          {
            preferredSize: 7.4,
            minSize: 5.8,
            weight: 'bold',
            family: 'sans-serif',
            align: 'center',
            baseline: 'middle',
          }
        );
      }

      // Two crisp tactile buttons: Réessayer / Quitter (keep y=166 so tap y > 165 matches!)
      const btnY = 166;
      const pulse = 0.75 + 0.25 * Math.sin(this.timer * 7);

      if (this.loseCursor === 0) {
        ctx.fillStyle = `rgba(102, 242, 141, ${0.22 * pulse})`;
        drawRoundRectPath(ctx, 48, btnY - 3, 134, 36, 7);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, 107, 122, ${0.22 * pulse})`;
        drawRoundRectPath(ctx, 202, btnY - 3, 134, 36, 7);
        ctx.fill();
      }

      drawPanelBox(
        ctx,
        52,
        btnY,
        126,
        30,
        this.loseCursor === 0 ? '#2b8a4e' : '#2a2238',
        this.loseCursor === 0 ? '#ffe066' : '#585070'
      );
      drawPanelBox(
        ctx,
        206,
        btnY,
        126,
        30,
        this.loseCursor === 1 ? '#993044' : '#2a2238',
        this.loseCursor === 1 ? '#ffe066' : '#585070'
      );

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const retryWord = this.hasSavedCheckpoint() ? 'Reprendre' : 'Réessayer';
      ctx.fillText(this.loseCursor === 0 ? `▶ ${retryWord}` : retryWord, 115, btnY + 15);
      ctx.fillText(this.loseCursor === 1 ? '▶ Quitter' : 'Quitter', 269, btnY + 15);
    }
  }

  getStatus(): 'active' | 'won' | 'aborted' {
    return this.done;
  }
}
