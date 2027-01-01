import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import LeadsScreen from '@/screens/leads/LeadsScreen';

export type LeadsStackParamList = {
  LeadsScreen: undefined;
};

const Stack = createNativeStackNavigator<LeadsStackParamList>();

export const LeadsStack = () => {
  return (
    <Stack.Navigator initialRouteName="LeadsScreen">
      <Stack.Screen options={{ headerShown: false }} name="LeadsScreen" component={LeadsScreen} />
    </Stack.Navigator>
  );
};
