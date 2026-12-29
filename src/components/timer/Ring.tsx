import Svg, { Circle } from 'react-native-svg';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { ReactNode } from 'react';
import { colors } from '../../theme/colors';
import { AuroraRing, neonFxEnabled } from '../NeonFx';
import { useIsFocused } from '@react-navigation/native';

// 타이머 화면 공용 진행 링 — progress 0~1
export default function Ring({
  progress,
  color = colors.primary,
  children,
  size,
}: {
  progress: number;
  color?: string;
  children?: ReactNode;
  size?: number;
}) {
  const { height } = useWindowDimensions();
  const focused = useIsFocused();
  // 짧은 화면(SE 등)에서는 링을 줄여 버튼·설정이 한 화면에 들어오게
  if (size == null) size = height < 760 ? 210 : 260;
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  // 네온 테마: SVG 링 대신 오로라 궤도
  if (neonFxEnabled()) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <AuroraRing size={size} progress={p} running={p > 0} active={focused} />
        {children}
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.primaryLight} strokeWidth={8} fill="transparent" />
        {p > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={8}
            fill="transparent"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - p)}
            strokeLinecap="round"
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}
