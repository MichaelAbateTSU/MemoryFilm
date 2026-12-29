import { Composition, registerRoot } from 'remotion';
import { FPS, HEIGHT, MIN_FRAMES, WIDTH } from '@memoryfilm/contracts';
import { MemoryFilm } from './MemoryFilm.tsx';
import type { FilmProps } from './MemoryFilm.tsx';

const Root = () => (
  <Composition
    id="MemoryFilm"
    component={MemoryFilm}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    durationInFrames={MIN_FRAMES}
    defaultProps={{} as FilmProps}
    calculateMetadata={({ props }) => ({ durationInFrames: props.manifest?.durationInFrames ?? MIN_FRAMES })}
  />
);
registerRoot(Root);
