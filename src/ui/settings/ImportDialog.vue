<script setup lang="ts">
import type { Preview } from '../../domain/backup'
import { fmt } from '../../domain/journal'
import { snapshot, restore, busy, close, failure } from '../store'
import Sheet from '../components/Sheet.vue'
defineProps<{ preview: Preview }>()
const base = snapshot.value!
</script>
<template>
  <Sheet title="导入预览" @submit="restore(preview, base)">
    <dl class="nl-preview">
      <dt>来源</dt>
      <dd>{{ preview.source }}</dd>
      <template v-if="preview.checked !== undefined">
        <dt>文件校验</dt>
        <dd>{{ preview.checked ? 'SHA-256 一致' : '文件未附校验值，已检查格式' }}</dd>
      </template>
      <template v-if="preview.created"
        ><dt>导出时间</dt>
        <dd>
          {{
            preview.created.length === 10
              ? preview.created
              : new Date(preview.created).toLocaleString('zh-CN')
          }}
        </dd></template
      >
      <dt>记录范围</dt>
      <dd>{{ preview.range }}</dd>
      <dt>记录</dt>
      <dd>{{ preview.entries }} 笔 · {{ fmt(preview.total) }}</dd>
      <dt>内容</dt>
      <dd>
        {{ preview.categories }} 类 · {{ preview.activities }} 项活动 · {{ preview.combos }} 个组合
      </dd>
    </dl>
    <p class="nl-confirm-copy">
      将替换当前手记。导入前会自动保留一份本机副本，下一次导入将更新此副本。{{
        preview.source.includes('原型') ? '原型文件可能包含示例记录，请核对。' : ''
      }}{{ base.head.linked ? '导入后将断开同步。' : '' }}
    </p>
    <div class="nl-formrow">
      <button class="nl-secondary" type="button" @click="close">取消</button
      ><button class="nl-pri" type="submit" :disabled="busy || !!failure?.conflict">替换并导入</button>
    </div>
  </Sheet>
</template>
