import { useCallback, useState } from 'react'
import { useCluster } from '@kite-dev/plugin-sdk/hooks'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@kite-dev/plugin-sdk/ui'
import { useQueryClient } from '@tanstack/react-query'

import { DashboardToolbar } from './components/toolbar'
import { useTranslation } from './i18n'
import { PROM_QUERY_PREFIX, type DurationKey } from './prometheus'
import styles from './styles.module.css'
import { ClusterTab } from './tabs/cluster-tab'
import { ControlPlaneTab } from './tabs/control-plane-tab'
import { NodesTab } from './tabs/nodes-tab'
import { ResourcesTab } from './tabs/resources-tab'

type TabId = 'cluster' | 'nodes' | 'resources' | 'control-plane'

export default function DashboardPage() {
  const { t } = useTranslation()
  const { currentCluster } = useCluster()
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<TabId>('cluster')
  const [duration, setDuration] = useState<DurationKey>('1h')
  const [refreshMs, setRefreshMs] = useState<number>(30000)
  const [selectedNode, setSelectedNode] = useState<string>('')

  const handleRefresh = useCallback(() => {
    void queryClient.refetchQueries({
      queryKey: [PROM_QUERY_PREFIX],
      type: 'active',
    })
  }, [queryClient])

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>{t('title')}</h1>
          <p className={styles.subtitle}>
            {currentCluster
              ? t('subtitleWithCluster', { cluster: currentCluster })
              : t('subtitle')}
          </p>
        </div>

        <DashboardToolbar
          duration={duration}
          onDurationChange={setDuration}
          refreshMs={refreshMs}
          onRefreshMsChange={setRefreshMs}
          onRefresh={handleRefresh}
        />
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabId)}>
        <TabsList>
          <TabsTrigger value="cluster">{t('tabs.cluster')}</TabsTrigger>
          <TabsTrigger value="nodes">{t('tabs.nodes')}</TabsTrigger>
          <TabsTrigger value="resources">{t('tabs.resources')}</TabsTrigger>
          <TabsTrigger value="control-plane">
            {t('tabs.controlPlane')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cluster">
          {activeTab === 'cluster' && (
            <ClusterTab duration={duration} refreshMs={refreshMs} />
          )}
        </TabsContent>

        <TabsContent value="nodes">
          {activeTab === 'nodes' && (
            <NodesTab
              duration={duration}
              refreshMs={refreshMs}
              selectedNode={selectedNode}
              onSelectNode={setSelectedNode}
            />
          )}
        </TabsContent>

        <TabsContent value="resources">
          {activeTab === 'resources' && (
            <ResourcesTab duration={duration} refreshMs={refreshMs} />
          )}
        </TabsContent>

        <TabsContent value="control-plane">
          {activeTab === 'control-plane' && (
            <ControlPlaneTab duration={duration} refreshMs={refreshMs} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
