<script setup lang="ts">
import { ref } from 'vue';
import Axios from '../axios';

const contact = ref('renzheng@shouguatian.com');
Axios.get('/security/config/').then(({ data }) => {
  if (data?.material_review_contact) {
    contact.value = data.material_review_contact;
  }
}).catch(() => {});
</script>

<template>
  <a-layout class="about-layout">
    <a-typography-title :heading="2">关于 shou瓜田</a-typography-title>
    <a-typography-paragraph style="font-size: 1.1em; color: var(--color-text-2)">
      shou瓜田，面向上海海洋大学师生与教育社区的交流空间。
    </a-typography-paragraph>

    <a-divider />

    <a-typography-title :heading="5">联系与认证材料</a-typography-title>
    <a-typography-paragraph style="color: var(--color-text-3)">
      {{ contact }}
    </a-typography-paragraph>
    <RouterLink to="/security/">
      <a-link>前往账号安全中心</a-link>
    </RouterLink>
  </a-layout>
</template>

<style lang="scss" scoped>
.about-layout {
  padding: 5vh 5vw;
  max-width: max(800px, 60vw);
  margin: 0 auto;
  h2 {
    margin: 0 0 12px;
  }
}
</style>
