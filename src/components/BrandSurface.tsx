import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { brand, radius } from '../utils/theme';

interface BrandSurfaceProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The single brand field (see `brand` in utils/theme): a quiet same-family
 * indigo → violet diagonal.  Text on it uses `brand.onBrand` /
 * `brand.onBrandSecondary`; never theme text colours.
 */
export const BrandSurface: React.FC<BrandSurfaceProps> = ({ children, style }) => (
  <LinearGradient
    colors={brand.gradient}
    start={{ x: 0, y: 0 }}
    end={{ x: 1, y: 1 }}
    style={[{ borderRadius: radius.lg, overflow: 'hidden' }, style]}
  >
    {children}
  </LinearGradient>
);
