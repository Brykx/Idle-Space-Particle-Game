<script lang="ts">
  import type { Game, View } from '../game.svelte';

  interface Props {
    view: View;
    game: Game;
    /** Open the sheet, at a particular page if given. */
    onopen: (tab?: 'sky') => void;
  }

  const { view, game, onopen }: Props = $props();
</script>

<!--
  The margin is one caption, the way a picture on a wall has one: what it is, how much of it,
  and roughly what comes next. Everything else is in the sheet, which you summon.
-->
<section class="caption" class:watching={view.futureOpen} data-testid="caption">
  <button class="what" onclick={() => onopen()} title="Open the sheet">
    <span class="stage-name">{view.subject === 'none' ? 'Between stars' : view.stageName}</span>
    {#if view.subject !== 'none'}
      <span class="mass num">{view.mass}</span>
    {/if}
  </button>

  <!-- Keyed on the stage, so a promotion draws a new line rather than rewinding the old one
       from full to empty. -->
  {#key view.stageName}
    <div class="hairline" aria-hidden="true">
      <div class="drawn" style="width: {(view.hairline * 100).toFixed(2)}%"></div>
    </div>
  {/key}

  <p class="next">{view.captionNext}</p>

  <!-- A fork, already answered by the cloud's own leaning: it says which, and lets you change
       it while the body is at this stage. Nothing waits on it. -->
  {#if view.fork}
    {@const fork = view.fork}
    <p class="fork" data-testid="fork" data-fork={fork.id}>
      <span class="ask">{fork.ask}</span>
      {#each fork.options as option (option.id)}
        <button
          class="fork-option"
          class:chosen={option.chosen}
          aria-pressed={option.chosen}
          data-option={option.id}
          onclick={() => game.chooseFork(fork.id, option.id)}>{option.label}</button
        >
      {/each}
    </p>
  {/if}

  <!-- From Supermassive, the band across your sky turns out to be a galaxy, with the hole at its heart. -->
  {#if view.galaxyAvailable}
    <p class="fork galaxy">
      <button
        class="fork-option"
        data-testid="galaxy-toggle"
        aria-pressed={view.galaxyOpen}
        onclick={() => game.toggleGalaxy()}
        >{view.galaxyOpen ? (view.subject === 'world' ? 'Back to the world' : 'Back to the hole') : 'Its galaxy'}</button
      >
    </p>
  {/if}

  <!-- On the last rung, past the galaxy: everything that can ever be reached. -->
  {#if view.edgeAvailable}
    <p class="fork edge">
      <button class="fork-option" data-testid="edge-toggle" aria-pressed={view.edgeOpen} onclick={() => game.toggleEdge()}
        >{view.edgeOpen ? 'Back to its galaxy' : 'The edge'}</button
      >
    </p>
  {/if}

  <!-- Round the hole, the far future of your sky: two and a half minutes, left whenever you like. -->
  {#if view.futureAvailable}
    <p class="fork future">
      <button
        class="fork-option"
        data-testid="future-toggle"
        aria-pressed={view.futureOpen}
        onclick={() => (view.futureOpen ? game.backToNow() : game.letTimePass())}
        >{view.futureOpen ? 'Back to now' : 'Let time pass'}</button
      >
    </p>
  {/if}

  <!-- Visiting the living world during a run: the way back to the run. -->
  {#if view.worldVisit}
    <p class="fork world">
      <button class="fork-option" data-testid="world-toggle" aria-pressed="true" onclick={() => game.toggleWorld()}
        >{view.worldBack}</button
      >
    </p>
  {/if}

  <!-- From First Light on, the star's planets: the view steps back to see them, and in again. -->
  {#if view.systemAvailable}
    <p class="fork system">
      <button
        class="fork-option"
        data-testid="system-toggle"
        aria-pressed={view.systemOpen}
        onclick={() => game.toggleSystem()}>{view.systemOpen ? 'Back to the star' : 'Its planets'}</button
      >
    </p>
  {/if}

  {#if view.moment === 'collapse'}
    <!-- Nothing to press while it falls. -->
  {:else if view.worldVisit}
    <!-- Visiting the world: the run's own offers wait until you are back. -->
  {:else if view.held}
    <button class="pill" data-testid="caption-fall" onclick={() => onopen('sky')}>Let it fall…</button>
  {:else if view.choosing}
    <button class="pill" data-testid="caption-choose" onclick={() => onopen('sky')}
      >{view.feedingOffers.length > 0 || view.richOffers.length > 0 ? 'Choose what comes next' : 'Choose a cloud'}</button
    >
  {:else if view.complete && !view.richRun}
    <button class="pill" data-testid="caption-release" onclick={() => onopen('sky')}>Let it go…</button>
  {:else if view.beginnable}
    {@const current = view.beginnable}
    <button class="pill" data-testid="begin" onclick={() => game.buy(current.id, 1)}>
      Begin {current.name} <span class="num cost">{current.cost}</span>
    </button>
  {/if}
</section>

<style>
  .caption {
    position: absolute;
    left: max(2rem, env(safe-area-inset-left));
    bottom: max(2rem, env(safe-area-inset-bottom));
    width: min(19rem, calc(100vw - 4rem));
    pointer-events: none;
    text-shadow: 0 0 18px rgba(2, 3, 10, 0.95);
    transition: opacity 2.4s ease;
  }

  .caption > * {
    pointer-events: auto;
  }

  /* While the far future runs, the caption steps back with the present; its way back stays. */
  .caption.watching .what,
  .caption.watching .hairline,
  .caption.watching .next,
  .caption.watching .pill {
    opacity: 0.25;
    transition: opacity 2.4s ease;
  }

  .what {
    display: grid;
    gap: 0.15rem;
    padding: 0;
    border: none;
    background: none;
    text-align: left;
    color: var(--text);
  }

  .stage-name {
    font-size: 1.2rem;
    font-weight: 400;
    letter-spacing: 0.02em;
    color: var(--accent);
    transition: color 6s ease;
  }

  .mass {
    font-size: 0.86rem;
    color: var(--dim);
  }

  .hairline {
    margin: 0.55rem 0 0.4rem;
    height: 1px;
    background: rgba(200, 215, 255, 0.14);
  }

  .drawn {
    height: 100%;
    background: var(--accent);
    opacity: 0.8;
    transition: width 1.2s ease, background 6s ease;
  }

  .next {
    margin: 0;
    font-size: 0.76rem;
    line-height: 1.45;
    color: var(--dimmer);
  }

  .fork {
    display: flex;
    align-items: baseline;
    gap: 0.55rem;
    margin: 0.35rem 0 0;
    font-size: 0.76rem;
    color: var(--dimmer);
  }

  .fork-option {
    padding: 0;
    border: none;
    border-bottom: 1px solid transparent;
    background: none;
    font: inherit;
    color: var(--dim);
    transition: color 400ms ease, border-color 400ms ease;
  }

  .fork-option:hover {
    color: var(--text);
  }

  .fork-option.chosen {
    color: var(--accent);
    border-bottom-color: color-mix(in srgb, var(--accent) 55%, transparent);
  }

  .pill {
    margin-top: 0.65rem;
    padding: 0.32rem 0.75rem;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
    background: rgba(8, 11, 22, 0.55);
    backdrop-filter: blur(6px);
    font-size: 0.78rem;
    color: var(--text);
    transition: border-color 200ms ease, background 200ms ease;
  }

  .pill:hover {
    border-color: var(--accent);
    background: rgba(18, 24, 44, 0.75);
  }

  .cost {
    margin-left: 0.35rem;
    color: var(--dim);
  }

  @media (max-width: 720px) {
    .caption {
      left: max(1.1rem, env(safe-area-inset-left));
      bottom: max(1.3rem, env(safe-area-inset-bottom));
      width: calc(100vw - 2.2rem);
    }
  }
</style>
