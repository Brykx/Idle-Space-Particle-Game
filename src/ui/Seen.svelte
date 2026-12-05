<script lang="ts">
  import type { View } from '../game.svelte';

  const { view }: { view: View } = $props();
</script>

<!--
  What you have happened to see. Not a collection: nothing is worth more for having seen it,
  and nothing here can be made to happen. It only remembers.
-->
<section class="sights" data-testid="seen">
  <h2>Seen</h2>

  <p class="note">
    Now and then something passes through, only while someone is watching.
    {#if view.reducedMotion}With reduced motion on, only the sky's own can.{/if}
  </p>

  <ul>
    {#each view.sights as sight (sight.kind)}
      <li class:seen={sight.seen} title={sight.seen ? sight.about : undefined}>
        <span class="marker" aria-hidden="true"></span>
        <span class="name">{sight.name}</span>
        <span class="when num">{sight.seen ? sight.when : 'Not yet'}</span>
      </li>
    {/each}
  </ul>
</section>

<style>
  .sights {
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

  .note {
    margin: 0.7rem 0 0.6rem;
    font-size: 0.7rem;
    line-height: 1.5;
    color: var(--dimmer);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.22rem;
  }

  li {
    display: grid;
    grid-template-columns: 0.9rem 1fr auto;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--dimmer);
  }

  li.seen {
    color: var(--dim);
  }

  .when {
    font-size: 0.7rem;
    color: var(--dimmer);
  }

  .marker {
    justify-self: center;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    border: 1px solid var(--dimmer);
  }

  li.seen .marker {
    background: var(--accent);
    border-color: var(--accent);
  }
</style>
