import { StackActions, useNavigation } from '@react-navigation/native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  RefreshControl,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components-next/common/icon';
import { useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { leadReload } from '@/store/lead/leadReload';
import {
  selectLeads,
  selectLeadsAccountId,
  selectLeadsGeradoEm,
  selectLeadsStatus,
  selectVendidos,
} from '@/store/lead/leadSelectors';
import { CloseIcon, SearchIcon } from '@/svg-icons';
import { useTailwind } from '@/theme/useTailwind';
import { useTabBarHeight } from '@/utils';

import { LeadCard } from './components/LeadCard';
import { LeadFilters } from './components/LeadFilters';
import { LeadGroupHeader, LeadSubgroupHeader } from './components/LeadGroupHeader';
import { useLembrete } from './components/LembreteHost';
import { VendidosList } from './components/VendidosList';
import { useRelogio } from './useRelogio';
import { buildLeadList, filtroDaCarteira, TODOS, type Row } from './viewModel/leadListViewModel';
import { TONES } from './viewModel/leadTones';

const Busca = ({ busca, onBusca }: { busca: string; onBusca: (busca: string) => void }) => {
  const tailwind = useTailwind();
  const cinza = tailwind.color('text-slate-900');
  return (
    <View
      style={tailwind.style('min-h-[44px] flex-row items-center pl-3 rounded-[12px] bg-slate-100')}>
      <Icon size={20} icon={<SearchIcon stroke={cinza} />} />
      <TextInput
        value={busca}
        onChangeText={onBusca}
        accessibilityLabel={i18n.t('ARQOS_LEADS.BUSCA.ROTULO')}
        placeholder={i18n.t('ARQOS_LEADS.BUSCA.ROTULO')}
        placeholderTextColor={cinza}
        autoCorrect={false}
        returnKeyType="search"
        style={tailwind.style(
          'flex-1 min-h-[44px] px-2 py-0 text-[15px] font-inter-normal-20 text-slate-950',
        )}
      />
      {busca ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={i18n.t('ARQOS_LEADS.BUSCA.LIMPAR')}
          onPress={() => onBusca('')}
          style={tailwind.style('h-[44px] w-[44px] items-center justify-center')}>
          <Icon size={18} icon={<CloseIcon stroke={cinza} />} />
        </Pressable>
      ) : null}
    </View>
  );
};

const Erro = ({ tentando, onTentar }: { tentando: boolean; onTentar: () => void }) => {
  const tailwind = useTailwind();
  const { fundo, borda, texto } = TONES.vermelho;
  return (
    <View
      style={tailwind.style(
        'mx-4 mb-3 flex-row flex-wrap items-center justify-between gap-x-3 pl-3 rounded-[12px] border',
        fundo,
        borda,
      )}>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={tailwind.style(
          'shrink py-3 text-[14px] leading-[20px] font-inter-normal-20',
          texto,
        )}>
        {i18n.t('ARQOS_LEADS.ERRO.MENSAGEM')}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: tentando }}
        disabled={tentando}
        onPress={onTentar}
        style={tailwind.style('min-h-[44px] justify-center px-3', tentando && 'opacity-50')}>
        <Text
          style={tailwind.style('text-[14px] leading-[20px] font-inter-580-24 underline', texto)}>
          {i18n.t('ARQOS_LEADS.ERRO.TENTAR_DE_NOVO')}
        </Text>
      </Pressable>
    </View>
  );
};

const ListaDeLeads = () => {
  const tailwind = useTailwind();
  const navigation = useNavigation();
  const lembrete = useLembrete();
  const agora = useRelogio();
  const tabBarHeight = useTabBarHeight();
  const leads = useAppSelector(selectLeads);
  const vendidos = useAppSelector(selectVendidos);
  const geradoEm = useAppSelector(selectLeadsGeradoEm);
  const status = useAppSelector(selectLeadsStatus);
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const contaDaLista = useAppSelector(selectLeadsAccountId);
  const lista = useRef<FlashListRef<Row>>(null);

  const [filtro, setFiltro] = useState(TODOS);
  const [busca, setBusca] = useState('');
  const [paradosAberto, setParadosAberto] = useState(false);
  const [recarregando, setRecarregando] = useState(false);

  if (contaDaLista !== accountId || status === 'ocioso' || status === 'carregando') {
    return (
      <View style={tailwind.style('flex-1 items-center justify-center')}>
        <ActivityIndicator
          accessible
          accessibilityLabel={i18n.t('ARQOS_LEADS.CARREGANDO')}
          color={tailwind.color('text-slate-900')}
        />
      </View>
    );
  }

  // With no lead there is no search field either.
  const termo = leads.length ? busca.trim() : '';
  const { filtros, rows, filtroAtivo } = buildLeadList({ leads, filtro, busca, paradosAberto });
  // The group emptied: if it fills again, the broker stays where they were taken. A filter that only
  // gave way to the search is kept, and returns without it.
  const filtroValido = filtroDaCarteira(leads, filtro);
  if (filtroValido !== filtro) setFiltro(filtroValido);

  const buscar = (texto: string) => {
    setBusca(texto);
    lista.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const recarregar = async () => {
    setRecarregando(true);
    await leadReload.reloadNow();
    setRecarregando(false);
  };
  const abrir = (displayId: number) =>
    navigation.dispatch(StackActions.push('ChatScreen', { conversationId: displayId }));
  const lembrar = (displayId: number) => {
    Keyboard.dismiss();
    lembrete.open(displayId);
  };

  const renderItem = ({ item, index }: { item: Row; index: number }) => {
    if (item.type === 'grupo') {
      return (
        <LeadGroupHeader
          grupo={item}
          primeiro={index === 0}
          onAlternar={() => setParadosAberto(aberto => !aberto)}
        />
      );
    }
    if (item.type === 'subgrupo') return <LeadSubgroupHeader subgrupo={item} />;
    return <LeadCard lead={item.lead} agora={agora} onAbrir={abrir} onLembrar={lembrar} />;
  };

  // With an error on the first load, whether there are leads is not known.
  const semNada = geradoEm ? i18n.t('ARQOS_LEADS.VAZIO') : null;
  const aviso = leads.length ? i18n.t('ARQOS_LEADS.BUSCA.SEM_RESULTADO', { termo }) : semNada;

  return (
    <>
      {leads.length ? (
        <>
          <View style={tailwind.style('px-4 pb-2')}>
            <Busca busca={busca} onBusca={buscar} />
          </View>
          <LeadFilters filtros={filtros} ativo={filtroAtivo} onEscolher={setFiltro} />
        </>
      ) : null}
      {status === 'erro' ? <Erro tentando={recarregando} onTentar={recarregar} /> : null}
      <FlashList
        ref={lista}
        // Another filter is another list: it starts from the top.
        key={filtroAtivo}
        data={rows}
        extraData={agora}
        keyExtractor={row => row.key}
        getItemType={row => row.type}
        renderItem={renderItem}
        // On by default, it would follow the first lead in sight when the broker's answer sends it to
        // another group, leaving behind those that still wait.
        maintainVisibleContentPosition={{ disabled: true }}
        refreshControl={<RefreshControl refreshing={recarregando} onRefresh={recarregar} />}
        ListEmptyComponent={
          aviso ? (
            <Text
              accessibilityLiveRegion="polite"
              style={tailwind.style(
                'py-12 text-center text-[15px] leading-[20px] font-inter-normal-20 text-slate-900',
              )}>
              {aviso}
            </Text>
          ) : null
        }
        ListFooterComponent={
          vendidos.length && filtroAtivo === TODOS && !termo ? (
            <VendidosList vendidos={vendidos} />
          ) : null
        }
        contentContainerStyle={tailwind.style(`px-4 pb-[${tabBarHeight + 16}px]`)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />
    </>
  );
};

/** The broker's leads by situation. The tab of the new interface. */
const LeadsScreen = () => {
  const tailwind = useTailwind();
  const dono = useAppSelector(interfaceKey);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={tailwind.style('flex-1 bg-white')}>
      <StatusBar
        translucent
        backgroundColor={tailwind.color('bg-white')}
        barStyle={tailwind.isDark ? 'light-content' : 'dark-content'}
      />
      <Text
        accessibilityRole="header"
        style={tailwind.style(
          'px-4 pt-3 pb-3 text-[26px] leading-[32px] font-inter-580-24 text-slate-950',
        )}>
        {i18n.t('ARQOS_LEADS.TITULO')}
      </Text>
      {/* The filter and the search belong to one user, in one account. */}
      <ListaDeLeads key={dono} />
    </SafeAreaView>
  );
};

export default LeadsScreen;
