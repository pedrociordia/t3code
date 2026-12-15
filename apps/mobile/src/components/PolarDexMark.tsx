import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function PolarDexMark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="PolarDex"
      height={props.height}
      width={props.height}
      viewBox="0 0 24 24"
    >
      <ThemedPath
        d="M5.5 1H18.5A4.5 4.5 0 0 1 23 5.5V18.5A4.5 4.5 0 0 1 18.5 23H5.5A4.5 4.5 0 0 1 1 18.5V5.5A4.5 4.5 0 0 1 5.5 1ZM8.25 4A4.25 4.25 0 1 0 8.25 12.5A4.25 4.25 0 1 0 8.25 4ZM8.25 6.15A2.1 2.1 0 1 1 8.25 10.35A2.1 2.1 0 1 1 8.25 6.15ZM17 4.5A1.6 1.6 0 1 0 17 7.7A1.6 1.6 0 1 0 17 4.5ZM6 15H18A1 1 0 0 1 19 16V18.5A1 1 0 0 1 18 19.5H6A1 1 0 0 1 5 18.5V16A1 1 0 0 1 6 15Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillRule="evenodd"
      />
    </Svg>
  );
}
