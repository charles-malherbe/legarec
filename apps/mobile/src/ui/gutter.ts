import { useWindowDimensions } from 'react-native';

/** Beyond it a line is too long to read: on a tablet, or a phone laid flat, the pages keep to the middle. */
export const READABLE = 760;
export const gutterOf = (width: number) => Math.max(0, Math.round((width - READABLE) / 2));
export const useGutter = () => gutterOf(useWindowDimensions().width);
