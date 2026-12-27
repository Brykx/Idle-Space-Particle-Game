<script lang="ts">
  import type { Game, View } from '../game.svelte';

  const { view, game }: { view: View; game: Game } = $props();

  // Two steps, and the second says what it will take rather than "Are you sure?". The point
  // of this screen is that the player understands the trade before making it.
  let armed = $state(false);
  let falling = $state(false);
  let resting = $state(false);

  /** "A dense core" -> "a dense core", for the middle of a sentence. Names stay as they are. */
  const lower = (name: string): string => (/^(A|An|Two) /.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);

  /** "an Orange Dwarf", "a Blue Giant". */
  const a = (name: string): string => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
  let renaming = $state<number | null>(null);
  let draft = $state('');

  function startRename(id: number, name: string): void {
    renaming = id;
    draft = name;
  }

  function finishRename(event: SubmitEvent): void {
    event.preventDefault();
    if (renaming !== null) game.renameStar(renaming, draft);
    renaming = null;
  }
</script>

<section class="sky-panel" data-testid="sky">
  {#if view.choosing}
    <div class="choose" data-testid="choose">
      {#if view.held && view.feeding}
        <!-- First Dark: the moment is the player's to start, and nothing is lost by waiting. -->
        <div class="limit" data-testid="held">
          <h2>At the limit</h2>
          <p class="state">
            {view.feeding.star}'s neutron star is {view.feeding.suns}, held up only by its spin. Past
            this, nothing holds.
          </p>
          {#if falling && view.moment !== 'collapse'}
            <p class="cost">
              Everything near it goes dark for a while. When the light comes back, it will be
              bending round a black hole.
            </p>
            <div class="actions">
              <button class="go" data-testid="let-it-fall" onclick={() => { game.letItFall(); falling = false; }}>Let it fall</button>
              <button class="cancel" onclick={() => (falling = false)}>Not yet</button>
            </div>
          {:else if view.moment !== 'collapse'}
            <button class="arm" data-testid="arm-fall" onclick={() => (falling = true)}>Let it fall…</button>
            <p class="hint">It can wait through a star or two, if you would rather make one first.</p>
          {/if}
        </div>
      {/if}

      <h2>Choose the next cloud</h2>
      <p class="hint">Nothing happens until you do, and nothing is lost by waiting.</p>
      <ul class="offers">
        {#each view.offers as offer (offer.index)}
          <li>
            <button class="offer" data-testid="offer" style="--hue: {offer.hue}" onclick={() => game.chooseCloud(offer.index)}>
              <span class="cloud-name">{offer.name}</span>
              <span class="ceiling">
                <span class="dot" style="background: {offer.colour}" aria-hidden="true"></span>
                up to {a(offer.ceiling)}
              </span>
              <span class="trait"><strong>{offer.trait}.</strong> {offer.traitBlurb}</span>
              <span class="facts">
                <span>a star {offer.eta}</span>
                <span class="num">{offer.worth} stardust{offer.discovery ? ' — a first' : ''}</span>
              </span>
            </button>
          </li>
        {/each}
      </ul>

      {#if view.richOffers.length > 0}
        <!-- After the hole's ladder: what your stars made is in the clouds now, and one of them
             can make a world. Offered until one is taken; only one world is ever made this way. -->
        <h2>Or one rich in what your stars made</h2>
        <p class="hint">
          This time the run stops at the Planet, and the rest of the cloud makes the star beside it.
          Only these last long enough for life to get anywhere.
        </p>
        <ul class="offers rich">
          {#each view.richOffers as offer (offer.index)}
            <li>
              <button class="offer rich-offer" data-testid="rich-offer" style="--hue: {offer.hue}" onclick={() => game.chooseRich(offer.index)}>
                <span class="cloud-name">{offer.name}</span>
                <span class="ceiling">
                  <span class="dot" style="background: {offer.colour}" aria-hidden="true"></span>
                  a world, by {lower(offer.light)}
                </span>
                <span class="trait">{offer.line}</span>
                <span class="facts"><span>a world {offer.eta}</span></span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      {#if view.feedingOffers.length > 0}
        {@const firstOffer = view.feedingOffers[0]}
        <h2>{firstOffer?.first ? `Or feed ${firstOffer.star}'s neutron star` : 'Or feed the black hole'}</h2>
        <ul class="offers feedings">
          {#each view.feedingOffers as offer (offer.index)}
            <li>
              <button class="offer feeding" data-testid="feeding-offer" onclick={() => game.chooseFeeding(offer.index)}>
                <span class="cloud-name">{offer.name}</span>
                <span class="ceiling">{offer.length}</span>
                <span class="trait">
                  {#if offer.first}
                    What its supernova left: a star's core, the size of a city. Fed past 2.3 suns, nothing holds it up.
                  {:else if offer.reaches}
                    Enough to take it past {offer.reaches}.
                  {:else}
                    It changes nothing but the hole.
                  {/if}
                </span>
                <span class="facts"><span>to about {offer.to}</span></span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {:else if view.feeding}
    <div class="current feeding-now" data-testid="feeding-now">
      <p class="cloud">
        {view.feeding.first ? `${view.feeding.star}'s neutron star` : 'Your black hole'}
        <span class="dim">· fed by {lower(view.feeding.name)}</span>
      </p>
      <p class="state">
        It is {view.feeding.suns} now, and will be about {view.feeding.to} when everything has fallen in{view.feeding.left ? `, ${view.feeding.left}` : ''}.
      </p>
      {#if view.feeding.canRest}
        {#if resting}
          <p class="cost">It keeps everything that has fallen in so far. The rest of the feeding goes.</p>
          <div class="actions">
            <button class="go" data-testid="rest" onclick={() => { game.restHole(); resting = false; }}>Let it rest</button>
            <button class="cancel" onclick={() => (resting = false)}>Not yet</button>
          </div>
        {:else}
          <button class="arm" data-testid="arm-rest" onclick={() => (resting = true)}>Let it rest…</button>
        {/if}
      {:else}
        <p class="hint">At 2.3 suns it will wait for you, held up by its spin.</p>
      {/if}
    </div>
  {:else}
    <div class="current" class:ready={view.canRelease} data-testid="current">
      <p class="cloud">
        {view.cloudName}
        {#if view.richRun}
          <span class="dim">· {view.cloudTrait}, rich in what your stars made</span>
        {:else}
          <span class="dim">· {view.cloudTrait}, can make up to {a(view.cloudCeiling)}</span>
        {/if}
      </p>

      {#if view.richRun}
        {#if view.complete}
          <p class="state">Nothing more is falling on it. The world is finished.</p>
        {:else}
          <p class="state">
            In every run so far, the body you grew became the star. This time you are the world: the
            rest of the cloud is making {view.richStar} beside it, out of view, and the light on the rocks
            is its light.
          </p>
        {/if}
      {:else if view.canRelease}
        {#if view.complete}
          <p class="state">Its cloud is spent. The star is finished.</p>
        {:else}
          <p class="state">
            Its cloud still holds {Math.max(1, Math.round(view.remaining * 100))}%. Letting it go now
            keeps it {a(view.releaseAs)}.
          </p>
        {/if}
        <p class="payout">
          As {a(view.releaseAs).split(' ')[0]} <strong>{view.releaseAs}</strong> it leaves {view.releaseFate}, and pays
          <strong class="num">{view.releaseStardust}</strong> stardust{#if view.releaseDiscovery}, and
            <strong class="num">{view.releaseDiscovery}</strong> more for the first of its kind{/if}.
        </p>
        {#if armed}
          <p class="cost">
            This run ends: its mass, its energy, every level. The star goes into your sky, with
            its name and the day you made it.
          </p>
          <div class="actions">
            <button class="go" data-testid="release" onclick={() => { game.release(); armed = false; }}>Let it go</button>
            <button class="cancel" onclick={() => (armed = false)}>Not yet</button>
          </div>
        {:else}
          <button class="arm" data-testid="arm-release" onclick={() => (armed = true)}>Let it go…</button>
        {/if}
      {:else}
        <p class="state">Once this becomes a star you can let it go, and it will stay in your sky.</p>
      {/if}

      {#if view.eta && !view.complete}
        <p class="hint">Its cloud will be spent {view.eta}.</p>
      {/if}
    </div>
  {/if}

  {#if view.sky.length > 0 || view.stardust !== '0'}
    <div class="readouts">
      <div>
        <p class="label">Stardust</p>
        <p class="value num">{view.stardust}</p>
      </div>
      <div>
        <p class="label">Stars</p>
        <p class="value num">{view.sky.length}</p>
      </div>
      <div>
        <p class="label">The sky gives</p>
        <p class="value num">{view.skyBonus}</p>
      </div>
    </div>

    {#if view.life}
      {@const life = view.life}
      <div class="world" data-testid="world">
        <h2>Your world</h2>
        <p class="hole-name">{life.rung} <span class="num">· {life.kinds}</span></p>
        <p class="blurb">{life.line}</p>
        <p class="detail">{life.blurb}</p>
        <p class="detail">
          {life.world} by {life.star}, {life.light}. Life began on it on {life.began}, {life.origin}.{life.leaves
            ? ` What eats light is ${life.leaves}.`
            : ''}
        </p>
        {#if life.earth}
          <p class="detail">On Earth: {life.earth}.</p>
        {/if}
        {#if life.fork}
          {@const fork = life.fork}
          <p class="fork-line" data-testid="life-fork" data-fork={fork.id}>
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
        {#if view.worldVisitAvailable}
          <button class="arm visit" data-testid="world-visit" aria-pressed={view.worldVisit} onclick={() => game.toggleWorld()}
            >{view.worldVisit ? view.worldBack : 'Visit it'}</button
          >
        {/if}
        {#if life.next}
          <div class="hairline" aria-hidden="true">
            <div class="drawn" style="width: {(life.fraction * 100).toFixed(2)}%"></div>
          </div>
          <p class="detail">Towards {life.next}, {life.nextIn}. It goes on by itself, there or away.</p>
        {/if}
      </div>
    {/if}

    {#if view.hole}
      <div class="hole" data-testid="hole">
        <h2>Your black hole</h2>
        <p class="hole-name">{view.hole.className} <span class="num">· {view.hole.suns}</span></p>
        <p class="blurb">{view.hole.blurb}</p>
        <p class="detail">
          Made from {view.hole.star}'s neutron star on {view.hole.born}.{#if view.hole.mergers > 0}
            {view.hole.mergers === 1 ? ' One more neutron star has' : ` ${view.hole.mergers} more neutron stars have`} fallen in since.{/if}
          About as heavy as {view.hole.analogue}.
        </p>
        {#if !view.hole.atLimit}
          <div class="hairline" aria-hidden="true">
            <div class="drawn" style="width: {(view.hole.fraction * 100).toFixed(2)}%"></div>
          </div>
          <p class="detail">Towards {view.hole.next}. It grows only while it is fed.</p>
        {:else}
          <p class="detail">At the end of its ladder, nothing more can fall in fast enough to feed it.</p>
        {/if}
      </div>
    {/if}

    <h2>What the sky remembers</h2>
    <div class="tree">
      {#each view.stardustUpgrades as up (up.id)}
        <article class="card" class:maxed={up.maxed} data-testid="tree-card">
          <header>
            <h3>{up.name}</h3>
            <span class="level num">{up.level} / {up.maxLevel}</span>
          </header>
          <p class="blurb">{up.blurb}</p>
          <div class="meta">
            <span class="per">{up.perLevel}</span>
            <span class="effect">{up.effect}</span>
          </div>
          <button class="buy" disabled={!up.affordable || up.maxed} onclick={() => game.buyStardust(up.id)}>
            {#if up.maxed}Complete{:else}<span>Buy</span><span class="num">{up.cost}</span>{/if}
          </button>
        </article>
      {/each}
    </div>

    {#if view.sky.length > 0}
      <h2>Your stars</h2>
      <ul class="catalogue" data-testid="catalogue">
        {#each view.sky as star (star.id)}
          <li>
            <span class="dot" style="background: {star.colour}" aria-hidden="true"></span>
            <div class="entry">
              {#if renaming === star.id}
                <form onsubmit={finishRename}>
                  <!-- svelte-ignore a11y_autofocus -->
                  <input bind:value={draft} maxlength="24" aria-label="Name for this star" autofocus />
                  <button type="submit">Keep</button>
                </form>
              {:else}
                <button class="name" title="Rename" onclick={() => startRename(star.id, star.name)}>{star.name}</button>
              {/if}
              <span class="detail">
                {star.className}{star.completed ? '' : ', stopped short'} · {star.made} · {star.took}
              </span>
              {#if star.system}
                <span class="detail system">{star.system}</span>
              {/if}
              {#if star.fell}
                <span class="detail system">Its neutron star fell into your black hole.</span>
              {/if}
              {#if star.alive}
                <span class="detail system alive">Its world is alive.</span>
              {:else if star.reached}
                <span class="detail system alive">{star.reached}</span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .sky-panel {
    display: grid;
    gap: 0.7rem;
  }

  h2 {
    margin: 0.3rem 0 0;
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    opacity: 0.6;
  }

  .hint,
  .cost,
  .state {
    margin: 0.35rem 0 0;
    font-size: 0.74rem;
    line-height: 1.45;
    opacity: 0.75;
  }

  .cost {
    opacity: 0.95;
    color: #ffd9a8;
  }

  .current {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0.6rem 0.7rem;
    background: rgba(9, 13, 26, 0.5);
  }

  .current.ready {
    border-color: rgba(255, 236, 200, 0.45);
  }

  /* A neutron star at the limit: the one moment in the game that waits to be asked for. */
  .limit {
    margin-bottom: 0.6rem;
    border: 1px solid rgba(214, 196, 255, 0.4);
    border-radius: 10px;
    padding: 0.6rem 0.7rem;
    background: rgba(12, 10, 26, 0.6);
  }

  .feedings .offer {
    border-style: dashed;
  }

  /* A cloud that makes a world: lit warmly from one side, as the world will be. */
  .rich-offer {
    background: radial-gradient(circle at 92% 50%, rgba(255, 214, 150, 0.12), transparent 50%),
      linear-gradient(120deg, hsl(var(--hue) 45% 30% / 0.28), rgba(9, 13, 26, 0.5) 70%);
  }

  .world {
    display: grid;
    gap: 0.25rem;
    border: 1px solid rgba(150, 220, 180, 0.28);
    border-radius: 10px;
    padding: 0.6rem 0.7rem;
    background: radial-gradient(circle at 12% 30%, rgba(140, 220, 170, 0.08), transparent 55%), rgba(4, 8, 10, 0.7);
  }

  .world h2 {
    margin: 0;
  }

  .world .blurb,
  .world .detail {
    margin: 0;
  }

  .world .hairline {
    margin: 0.3rem 0 0.1rem;
    height: 1px;
    background: rgba(200, 235, 215, 0.14);
  }

  .world .drawn {
    height: 100%;
    background: rgba(170, 235, 190, 0.8);
  }

  .fork-line {
    margin: 0.2rem 0 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.74rem;
  }

  .fork-line .ask {
    opacity: 0.65;
  }

  .fork-option {
    padding: 0.15rem 0.55rem;
    border-radius: 999px;
    font-size: 0.72rem;
    opacity: 0.7;
  }

  .fork-option.chosen {
    opacity: 1;
    border-color: rgba(170, 235, 190, 0.6);
  }

  .alive {
    color: rgba(170, 235, 190, 0.9);
  }

  .hole {
    display: grid;
    gap: 0.25rem;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0.6rem 0.7rem;
    background: radial-gradient(circle at 12% 30%, rgba(255, 196, 120, 0.08), transparent 55%), rgba(4, 5, 10, 0.7);
  }

  .hole h2 {
    margin: 0;
  }

  .hole-name {
    margin: 0;
    font-size: 0.95rem;
  }

  .hole-name .num {
    font-size: 0.8rem;
    opacity: 0.7;
  }

  .hole .blurb,
  .hole .detail {
    margin: 0;
  }

  .hole .hairline {
    margin: 0.3rem 0 0.1rem;
    height: 1px;
    background: rgba(200, 215, 255, 0.14);
  }

  .hole .drawn {
    height: 100%;
    background: rgba(255, 214, 160, 0.8);
  }

  .cloud {
    margin: 0;
    font-size: 0.9rem;
  }

  .dim {
    opacity: 0.6;
    font-size: 0.75rem;
  }

  .payout {
    margin: 0.45rem 0 0;
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .actions {
    display: flex;
    gap: 0.4rem;
    margin-top: 0.5rem;
  }

  button {
    font: inherit;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: rgba(255, 255, 255, 0.04);
    color: inherit;
    padding: 0.35rem 0.6rem;
    cursor: pointer;
  }

  button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .arm,
  .go {
    margin-top: 0.5rem;
    border-color: rgba(255, 236, 200, 0.5);
  }

  .go {
    flex: 1;
  }

  .offers {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }

  .offer {
    width: 100%;
    display: grid;
    gap: 0.2rem;
    text-align: left;
    padding: 0.6rem 0.7rem;
    border-radius: 10px;
    border-color: hsl(var(--hue) 40% 50% / 0.35);
    background: linear-gradient(120deg, hsl(var(--hue) 45% 30% / 0.28), rgba(9, 13, 26, 0.5) 70%);
  }

  .offer:hover {
    border-color: hsl(var(--hue) 50% 65% / 0.6);
  }

  .cloud-name {
    font-size: 0.92rem;
  }

  .ceiling,
  .trait,
  .facts {
    font-size: 0.74rem;
    opacity: 0.8;
  }

  .facts {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    opacity: 0.65;
  }

  .dot {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    margin-right: 0.3rem;
    box-shadow: 0 0 6px currentColor;
    vertical-align: middle;
  }

  .readouts {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.5rem;
  }

  .label {
    margin: 0;
    font-size: 0.64rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.6;
  }

  .value {
    margin: 0.1rem 0 0;
    font-size: 1.1rem;
  }

  .tree {
    display: grid;
    gap: 0.5rem;
  }

  .card {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0.5rem 0.7rem;
    background: rgba(9, 13, 26, 0.5);
  }

  .card.maxed {
    opacity: 0.6;
  }

  .card header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  h3 {
    margin: 0;
    font-size: 0.85rem;
  }

  .blurb {
    margin: 0.2rem 0 0.35rem;
    font-size: 0.72rem;
    line-height: 1.4;
    opacity: 0.65;
  }

  .meta {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.7rem;
    opacity: 0.8;
  }

  .buy {
    display: flex;
    justify-content: space-between;
    width: 100%;
    margin-top: 0.45rem;
  }

  .catalogue {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.35rem;
  }

  .catalogue li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .entry {
    display: grid;
  }

  .name {
    border: none;
    background: none;
    padding: 0;
    font-size: 0.85rem;
    text-align: left;
  }

  .detail {
    font-size: 0.7rem;
    opacity: 0.6;
  }

  input {
    font: inherit;
    color: inherit;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 0.2rem 0.4rem;
    width: 11rem;
  }

  form {
    display: flex;
    gap: 0.3rem;
  }
</style>
