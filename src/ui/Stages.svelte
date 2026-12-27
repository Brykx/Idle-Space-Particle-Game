<script lang="ts">
  import type { View } from '../game.svelte';

  const { view }: { view: View } = $props();
</script>

<!--
  The whole ladder, including the two bodies accretion cannot reach. Showing those greyed is
  the point: they are what a star leaves, not what it grows into, and the list should say so
  long before the player gets there.
-->
<section class="stages">
  <h2>The ladder</h2>

  <ol>
    {#each view.stages as stage (stage.id)}
      <li class:reached={stage.reached} class:current={stage.current} class:collapse={stage.viaCollapse}>
        <span class="marker" aria-hidden="true"></span>
        <span class="name">{stage.name}</span>
        <span class="analogue">{stage.analogue}</span>
        <span class="threshold num">{stage.threshold}</span>
      </li>
    {/each}
  </ol>

  <p class="note">
    Everything up to Blue Supergiant is accretion: you get there by getting heavier, as far as
    your cloud allows. The last two are not. A star does not grow into a neutron star; it is
    what a heavy star leaves when it is let go. Fed past the limit, one falls, and becomes a
    black hole.
  </p>

  {#if view.hole}
    <h2 class="second">The hole's ladder</h2>
    <ol data-testid="hole-ladder">
      {#each view.holeLadder as rung (rung.id)}
        <li class:reached={rung.reached} class:current={rung.current}>
          <span class="marker" aria-hidden="true"></span>
          <span class="name">{rung.name}</span>
          <span class="analogue">{rung.analogue}</span>
          <span class="threshold num">{rung.from}</span>
        </li>
      {/each}
    </ol>
    <p class="note">
      Weighed in real suns. It ends at about fifty billion, where no disc can feed a hole any
      more: further out, gas becomes stars before it can fall in.
    </p>
    <ul class="facts" data-testid="hole-facts">
      <li>
        The collapse takes less than a millisecond. From outside it never finishes: its last light
        leaves more slowly every instant, redder and fainter.
      </li>
      <li>
        What is behind it is not hidden. Its light bends round the edge and reaches you anyway, and
        what you see round the shadow is your own sky.
      </li>
      <li>
        It does shine, a little: a few hundred-millionths of a degree warm. That is colder than the
        sky round it, so it is growing, not evaporating.
      </li>
      <li>
        Disturbed, a black hole rings like a bell, at notes set only by its mass and spin. The
        heavier it is, the lower it rings.
      </li>
    </ul>
  {/if}

  {#if view.lifeLadder.length > 0}
    <h2 class="second">Life's ladder</h2>
    <ol data-testid="life-ladder">
      {#each view.lifeLadder as rung (rung.id)}
        <li class:reached={rung.reached} class:current={rung.current}>
          <span class="marker" aria-hidden="true"></span>
          <span class="name">{rung.name}</span>
          <span class="analogue">{rung.reached ? rung.earth : ''}</span>
          <span class="threshold num">{rung.kinds}</span>
        </li>
      {/each}
    </ol>
    <p class="note">
      Earth's, because Earth's is the only history of life anyone knows. It is not fed and not
      tended: it goes on by itself, there or away, and takes about three weeks from First Life to
      the edge. The first three billion years pass in under five days, and the last half-billion
      in nine: like the hole's, this ladder slows as it climbs.
    </p>
  {/if}
</section>

<style>
  .stages {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: rgba(9, 13, 26, 0.5);
    padding: 0.5rem 0.7rem 0.7rem;
  }

  h2 {
    margin: 0;
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--dimmer);
  }

  h2.second {
    margin-top: 1rem;
  }

  .facts {
    margin: 0.6rem 0 0;
    padding-left: 1rem;
    display: grid;
    gap: 0.35rem;
    font-size: 0.72rem;
    line-height: 1.45;
    color: var(--dimmer);
  }

  ol {
    margin: 0.7rem 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.05rem;
  }

  li {
    display: grid;
    grid-template-columns: 0.9rem 1fr auto;
    grid-template-areas:
      'marker name threshold'
      'marker analogue analogue';
    align-items: center;
    gap: 0 0.5rem;
    padding: 0.28rem 0;
    font-size: 0.76rem;
    opacity: 0.4;
  }

  li.reached {
    opacity: 1;
  }

  .marker {
    grid-area: marker;
    justify-self: center;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    border: 1px solid var(--dimmer);
  }

  li.reached .marker {
    background: var(--accent);
    border-color: var(--accent);
  }

  li.current .marker {
    background: var(--warm);
    border-color: var(--warm);
    box-shadow: 0 0 0 3px rgba(255, 217, 160, 0.18);
  }

  li.collapse .marker {
    border-style: dashed;
    border-radius: 2px;
  }

  .name {
    grid-area: name;
    color: var(--dim);
  }

  li.current .name {
    color: var(--warm);
    font-weight: 600;
  }

  .analogue {
    grid-area: analogue;
    font-size: 0.68rem;
    color: var(--dimmer);
  }

  .threshold {
    grid-area: threshold;
    font-size: 0.7rem;
    color: var(--dimmer);
  }

  .note {
    margin: 0.8rem 0 0;
    padding-top: 0.6rem;
    border-top: 1px solid var(--line);
    font-size: 0.68rem;
    line-height: 1.5;
    color: var(--dimmer);
  }
</style>
