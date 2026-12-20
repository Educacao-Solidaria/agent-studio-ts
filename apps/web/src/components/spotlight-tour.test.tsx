import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTourState } from "./onboarding-tour.tsx";
import { computePopoverPosition, type SpotlightStep, SpotlightTour } from "./spotlight-tour.tsx";

const makeRect = (top: number, left: number, width: number, height: number): DOMRect =>
  ({
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

const SAMPLE_STEPS: SpotlightStep[] = [
  {
    id: "first",
    target: '[data-tour="a"]',
    area: "Área A",
    title: "Primeiro passo",
    description: "Explicação do primeiro elemento.",
  },
  {
    id: "second",
    target: '[data-tour="b"]',
    area: "Área B",
    title: "Segundo passo",
    description: "Explicação do segundo elemento.",
  },
];

describe("computePopoverPosition", () => {
  it("posiciona abaixo quando há espaço na viewport", () => {
    const pos = computePopoverPosition(makeRect(40, 200, 120, 40), { width: 1280, height: 720 });
    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBeGreaterThan(80);
  });

  it("inverte para cima quando está perto do rodapé", () => {
    const pos = computePopoverPosition(makeRect(650, 200, 120, 40), { width: 1280, height: 720 });
    expect(pos.placement).toBe("top");
    expect(pos.top).toBeLessThan(650);
  });

  it("centraliza quando não há retângulo alvo", () => {
    const pos = computePopoverPosition(null, { width: 1280, height: 720 });
    expect(pos.placement).toBe("center");
    expect(pos.left).toBeGreaterThan(0);
    expect(pos.top).toBeGreaterThan(0);
  });

  it("escolhe right sem sobrepor card nem NodeDrawer quando o balão é alto em 1280x720", () => {
    const card = makeRect(290, 160, 220, 110);
    const drawer = makeRect(56, 960, 320, 664);
    const size = { width: 376, height: 480 };
    const pos = computePopoverPosition(card, { width: 1280, height: 720 }, size, drawer);

    expect(pos.placement).toBe("right");
    expect(pos.left).toBeGreaterThanOrEqual(card.right + 14);
    expect(pos.left + size.width).toBeLessThanOrEqual(drawer.left - 16);
    expect(pos.top).toBeGreaterThanOrEqual(16);
    expect(pos.top + size.height).toBeLessThanOrEqual(720 - 16);
    expect(pos.arrowOffset).toBeDefined();
  });

  it("escolhe left quando o card está à direita perto do NodeDrawer em 1280x720", () => {
    const card = makeRect(280, 620, 220, 110);
    const drawer = makeRect(56, 960, 320, 664);
    const size = { width: 376, height: 460 };
    const pos = computePopoverPosition(card, { width: 1280, height: 720 }, size, drawer);

    expect(pos.placement).toBe("left");
    expect(pos.left + size.width).toBeLessThanOrEqual(card.left - 14);
    expect(pos.left).toBeGreaterThanOrEqual(16);
    expect(pos.top).toBeGreaterThanOrEqual(16);
    expect(pos.top + size.height).toBeLessThanOrEqual(720 - 16);
  });

  it("posiciona à esquerda do status-popover no passo 8 sem sobreposição", () => {
    const statusBtn = makeRect(12, 1030, 110, 32);
    const statusPopover = makeRect(64, 976, 288, 180);
    const size = { width: 376, height: 280 };
    const pos = computePopoverPosition(
      statusBtn,
      { width: 1280, height: 720 },
      size,
      statusPopover,
    );

    expect(pos.placement).toBe("left");
    expect(pos.left + size.width).toBeLessThanOrEqual(statusPopover.left - 16);
    expect(pos.top).toBeGreaterThanOrEqual(16);
    expect(pos.top + size.height).toBeLessThanOrEqual(720 - 16);
  });

  it("clampa estritamente na viewport mesmo quando o balão é muito alto para telas pequenas", () => {
    const card = makeRect(200, 300, 220, 110);
    const size = { width: 376, height: 560 };
    const pos = computePopoverPosition(card, { width: 800, height: 600 }, size);

    expect(pos.top).toBeGreaterThanOrEqual(16);
    expect(pos.top + size.height).toBeLessThanOrEqual(600 - 16);
    expect(pos.left).toBeGreaterThanOrEqual(16);
    expect(pos.left + size.width).toBeLessThanOrEqual(800 - 16);
  });
});

describe("SpotlightTour", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("destaca o alvo, avança, volta e conclui salvando estado", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <div>
        <button type="button" data-tour="a">
          Botão A
        </button>
        <button type="button" data-tour="b">
          Botão B
        </button>
        <SpotlightTour open steps={SAMPLE_STEPS} onClose={onClose} />
      </div>,
    );

    expect(screen.getByRole("dialog", { name: "Tour guiado do Agent Studio" })).toBeTruthy();
    expect(screen.getByText("Primeiro passo")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Próximo" }));
    expect(screen.getByText("Segundo passo")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Anterior" }));
    expect(screen.getByText("Primeiro passo")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Próximo" }));
    await user.click(screen.getByRole("button", { name: "Concluir" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(loadTourState().completed).toBe(true);
  });

  it("fecha ao pressionar Escape e persiste conclusão", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<SpotlightTour open steps={SAMPLE_STEPS} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(loadTourState().completed).toBe(true);
  });

  it("exibe controles de narração quando há audioSrc e alterna silenciar", async () => {
    const user = userEvent.setup();
    const steps: SpotlightStep[] = [
      {
        id: "audio-step",
        target: '[data-tour="a"]',
        title: "Passo narrado",
        description: "Com áudio estático.",
        audioSrc: "/audio/tour/01-prompt.mp3",
      },
    ];

    render(<SpotlightTour open steps={steps} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Ouvir" })).toBeTruthy();
    const muteBtn = screen.getByRole("button", { name: "Silenciar" });
    await user.click(muteBtn);
    expect(screen.getByRole("button", { name: "Ativar voz" })).toBeTruthy();
  });

  it("chama onStepChange e evita cobrir o painel lateral em secondaryTarget", async () => {
    const user = userEvent.setup();
    const onStepChange = vi.fn();
    const pos = computePopoverPosition(
      makeRect(180, 900, 220, 120),
      { width: 1280, height: 720 },
      { width: 416, height: 300 },
      makeRect(64, 960, 320, 656),
    );
    expect(pos.left + 416).toBeLessThanOrEqual(960 - 16);

    const steps: SpotlightStep[] = [
      {
        id: "prompt",
        target: '[data-tour="a"]',
        secondaryTarget: '[data-tour="drawer"]',
        title: "Card Prompt",
        description: "Com painel aberto.",
      },
      {
        id: "cache",
        target: '[data-tour="b"]',
        title: "Card Cache",
        description: "Segundo card.",
      },
    ];

    render(
      <div>
        <button type="button" data-tour="a">
          Prompt
        </button>
        <button type="button" data-tour="b">
          Cache
        </button>
        <aside data-tour="drawer">Painel</aside>
        <SpotlightTour open steps={steps} onStepChange={onStepChange} onClose={vi.fn()} />
      </div>,
    );

    expect(onStepChange).toHaveBeenCalledWith(steps[0], 0);
    await user.click(screen.getByRole("button", { name: "Próximo" }));
    expect(onStepChange).toHaveBeenCalledWith(steps[1], 1);
  });

  it("sincroniza bidirecionalmente quando stepIndex controlado muda por clique externo em card", async () => {
    const user = userEvent.setup();
    const onStepChange = vi.fn();

    function ControlledHarness() {
      const [index, setIndex] = useState(0);
      return (
        <div>
          <button type="button" data-tour="a" onClick={() => setIndex(0)}>
            Card A
          </button>
          <button type="button" data-tour="b" onClick={() => setIndex(1)}>
            Card B
          </button>
          <SpotlightTour
            open
            steps={SAMPLE_STEPS}
            stepIndex={index}
            onStepIndexChange={setIndex}
            onStepChange={onStepChange}
            onClose={vi.fn()}
          />
        </div>
      );
    }

    render(<ControlledHarness />);
    expect(screen.getByText("Primeiro passo")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Card B" }));
    expect(screen.getByText("Segundo passo")).toBeTruthy();
    expect(onStepChange).toHaveBeenLastCalledWith(SAMPLE_STEPS[1], 1);

    await user.click(screen.getByRole("button", { name: "Ir para passo 1: Primeiro passo" }));
    expect(screen.getByText("Primeiro passo")).toBeTruthy();
    expect(onStepChange).toHaveBeenLastCalledWith(SAMPLE_STEPS[0], 0);
  });
});
