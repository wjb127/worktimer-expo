import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import CalendarView from './history/CalendarView';
import HeatmapView from './history/HeatmapView';
import BestView from './history/BestView';
import StatsScreen from './StatsScreen';
import { View } from 'react-native';
import AdBanner from '../components/AdBanner';
import { colors } from '../theme/colors';

const TopTab = createMaterialTopTabNavigator();

export default function HistoryScreen() {
  return (
    <View style={{ flex: 1 }}>
    <TopTab.Navigator
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkSub,
        tabBarIndicatorStyle: {
          backgroundColor: colors.primary,
        },
        tabBarLabelStyle: {
          fontSize: 14,
          fontWeight: '600',
        },
        tabBarStyle: {
          backgroundColor: colors.surface,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        },
      }}
    >
      <TopTab.Screen name="달력" component={CalendarView} />
      <TopTab.Screen name="히트맵" component={HeatmapView} />
      <TopTab.Screen name="베스트" component={BestView} />
      <TopTab.Screen name="통계" component={StatsScreen} />
    </TopTab.Navigator>
    <AdBanner />
    </View>
  );
}
