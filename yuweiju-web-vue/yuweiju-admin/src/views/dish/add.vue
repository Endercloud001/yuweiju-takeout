<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Cookies from 'js-cookie'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules, UploadProps } from 'element-plus'
import { apiBase } from '../../api/http'
import { getCategoryList } from '../../api/modules/category'
import { addDish, editDish, getDishById } from '../../api/modules/dish'
import DefaultImagePicker from '../../components/default-image-picker.vue'
import type { CategoryItem } from '../../types/category'
import type { DishDetail, DishFlavor, DishSaveBody } from '../../types/dish'
import type { DefaultImageItem } from '../../types/common'
import ornamentUrl from '../../assets/reference_images/顶部和底部花纹图片.png?url'
import topSquareUrl from '../../assets/reference_images/方形花纹_透明.png?url'

const route = useRoute()
const router = useRouter()

const categoryOptions = ref<CategoryItem[]>([])
const loading = ref(false)
const saving = ref(false)

const ornamentCss = computed(() => `url(${ornamentUrl})`)
const topSquareCss = computed(() => `url(${topSquareUrl})`)

const dishId = computed(() => {
  const raw = route.query.id
  const text = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw[0] : undefined
  const id = text ? Number(text) : NaN
  return Number.isFinite(id) ? id : null
})

const formRef = ref<FormInstance>()
interface DishFormModel {
  name: string
  categoryId: number | null
  price: string
  image: string
  description: string
}

const emptyForm = (): DishFormModel => ({
  name: '',
  categoryId: null,
  price: '',
  image: '',
  description: '',
})

const form = reactive(emptyForm())
const detail = shallowRef<DishDetail | null>(null)
const flavorDrafts = ref<Array<{ name: string; value: string; original?: DishFlavor }>>([])
const canSave = computed(() => !loading.value && !saving.value && (!dishId.value || detail.value?.id === dishId.value))

const rules: FormRules<DishFormModel> = {
  name: [{ required: true, message: '请输入菜品名称', trigger: 'blur' }],
  categoryId: [
    { required: true, message: '必须选择一个分类', trigger: 'change' },
    {
      validator: (_rule, value: number | null, callback) => {
        if (!value) {
          callback(new Error('必须选择一个分类'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
  price: [
    {
      validator: (_rule, value: string, callback) => {
        const trimmed = String(value ?? '').trim()
        const numberValue = Number(trimmed)
        if (!trimmed || !Number.isFinite(numberValue) || numberValue < 0) {
          callback(new Error('请输入正确的菜品价格'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

const uploadAction = computed(() => `${apiBase}/admin/common/upload`)
const uploadHeaders = computed<Record<string, string>>(() => {
  const token = Cookies.get('token')
  const headers: Record<string, string> = {}
  if (token) headers.token = token
  return headers
})

const defaultImagePickerVisible = ref(false)
const imagePreviewUrl = computed(() => form.image)

const handleUploadSuccess: UploadProps['onSuccess'] = (response) => {
  if (!response || typeof response !== 'object') {
    ElMessage.error('上传失败')
    return
  }
  const data = response as { code?: number; msg?: string; data?: string }
  if (Number(data.code) !== 1 || !data.data) {
    ElMessage.error(data.msg || '上传失败')
    return
  }
  form.image = data.data
  ElMessage.success('上传成功')
}

const handleUploadError: UploadProps['onError'] = () => {
  ElMessage.error('上传失败，请稍后重试')
}

function gotoList() {
  router.push({ name: 'Dish' })
}

function openDefaultImagePicker() {
  defaultImagePickerVisible.value = true
}

function handleDefaultImageSelected(image: DefaultImageItem) {
  form.image = image.url
  ElMessage.success('已选择默认图片')
}

function addFlavorRow() {
  flavorDrafts.value = [...flavorDrafts.value, { name: '', value: '' }]
}

function removeFlavorRow(index: number) {
  flavorDrafts.value = flavorDrafts.value.filter((_, i) => i !== index)
}

function editedFlavorValue(input: string) {
  const value = input.trim()
  if (value.startsWith('[')) {
    let options: unknown
    try {
      options = JSON.parse(value)
    } catch {
      throw new Error('口味数组格式有误，请检查引号和逗号')
    }
    if (!Array.isArray(options) || !options.length || options.some((item) => typeof item !== 'string' || !item.trim())) {
      throw new Error('口味数组中每一项都要填写文字')
    }
    return input
  }

  if (value.includes('，')) throw new Error('不同口味请用英文逗号分隔')
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) throw new Error('请填写口味细则，移除整组请点删除')
  return parts.join(',')
}

function buildFlavors() {
  const flavors: DishFlavor[] = []
  for (const row of flavorDrafts.value) {
    const { original } = row
    if (!original && !row.name.trim() && !row.value.trim()) continue

    // 旧口味可能是 JSON 或含中文逗号。只整理用户改过的字段。
    if (!row.name.trim()) throw new Error('请填写口味名称，移除整组请点删除')
    const name = row.name === original?.name ? row.name : row.name.trim()
    if (row.name !== original?.name && name.length > 4) throw new Error('口味名称最多 4 个字')
    const value = row.value === original?.value ? row.value : editedFlavorValue(row.value)
    flavors.push({ name, value })
  }
  return flavors
}

async function submit() {
  if (!canSave.value || !formRef.value) return
  const id = dishId.value
  saving.value = true
  try {
    const valid = await formRef.value.validate().catch(() => false)
    if (!valid || id !== dishId.value) return
    const flavors = buildFlavors()
    const payload: DishSaveBody = {
      name: form.name.trim(),
      categoryId: form.categoryId ?? 0,
      price: Number(form.price.trim()),
      image: form.image || undefined,
      description: form.description.trim() || undefined,
      flavors: flavors.length || detail.value?.flavors.length ? flavors : undefined,
    }
    if (id) await editDish({ ...payload, id })
    else await addDish(payload)

    if (id !== dishId.value) return
    ElMessage.success('保存成功')
    gotoList()
  } catch (e) {
    if (id === dishId.value) ElMessage.error(e instanceof Error ? e.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function fetchCategories() {
  try {
    const res = await getCategoryList(1)
    categoryOptions.value = res.data
  } catch {
    categoryOptions.value = []
  }
}

let detailRequest = 0
async function fetchDetail() {
  const request = ++detailRequest
  const id = dishId.value
  detail.value = null
  flavorDrafts.value = []
  Object.assign(form, emptyForm())
  loading.value = !!id
  if (!id) return
  try {
    const { data } = await getDishById(id)
    if (request !== detailRequest) return
    if (data?.id !== id || !Array.isArray(data.flavors)) throw new Error('菜品详情不完整，请重新加载')
    flavorDrafts.value = data.flavors.map((original) => ({
      name: original.name ?? '',
      value: original.value ?? '',
      original,
    }))
    form.name = data.name
    form.categoryId = data.categoryId
    form.price = String(data.price ?? '')
    form.image = data.image ?? ''
    form.description = data.description ?? ''
    detail.value = data
  } catch (e) {
    if (request === detailRequest) ElMessage.error(e instanceof Error ? e.message : '获取详情失败')
  } finally {
    if (request === detailRequest) loading.value = false
  }
}

onMounted(fetchCategories)
watch(dishId, fetchDetail, { immediate: true })
onBeforeUnmount(() => {
  detailRequest++
})
</script>

<template>
  <div class="dish-add-page">
    <section class="detail-frame">
      <header class="detail-topbar">
        <div class="topbar-square topbar-square-left"></div>
        <div class="topbar-square topbar-square-right"></div>
        <div class="topbar-left">
          <div class="topbar-title">余味居·{{ dishId ? '编辑' : '新增' }}菜品</div>
        </div>
        <div class="topbar-right">
          <span class="topbar-status-text">文火慢炖，着急不得</span>
          <button class="topbar-close" type="button" aria-label="关闭" @click="gotoList">×</button>
        </div>
      </header>

      <div class="detail-body">
        <div class="detail-layout">
          <div class="card-border-outer">
            <div class="card-border-inner">
              <el-form
                ref="formRef"
                class="dish-form"
                :model="form"
                :rules="rules"
                label-width="110px"
                v-loading="loading"
              >
                <div class="form-grid">
                  <div class="left">
                    <el-form-item label="菜品名称" prop="name" required>
                      <el-input v-model="form.name" class="name-input" placeholder="请输入菜品名称" maxlength="20" />
                    </el-form-item>

                    <el-form-item label="菜品价格" prop="price" required>
                      <el-input v-model="form.price" class="price-input" placeholder="请输入价格" inputmode="decimal" />
                    </el-form-item>

                    <el-form-item label="口味做法配置">
                      <div class="flavor-panel" :data-open="flavorDrafts.length > 0 ? 'true' : 'false'">
                        <div v-if="flavorDrafts.length > 0" class="flavor-rows">
                          <div v-for="(r, i) in flavorDrafts" :key="i" class="flavor-row">
                            <el-input v-model="r.name" class="flavor-name" placeholder="请输入口味名称（4个字内）" maxlength="4" />
                            <el-input
                              v-model="r.value"
                              class="flavor-value"
                              placeholder="请输入口味细则，不同口味间用英文逗号分开"
                            />
                            <button class="flavor-delete" type="button" @click="removeFlavorRow(i)">删除</button>
                          </div>
                        </div>

                        <button class="flavor-btn" type="button" @click="addFlavorRow">
                          + 添加口味
                        </button>
                      </div>
                    </el-form-item>

                    <el-form-item label="菜品图片">
                      <div class="upload-row">
                        <el-upload
                          v-if="!imagePreviewUrl"
                          class="upload-card"
                          :action="uploadAction"
                          :headers="uploadHeaders"
                          :show-file-list="false"
                          :on-success="handleUploadSuccess"
                          :on-error="handleUploadError"
                        >
                          <div class="upload-inner">
                            <div class="upload-icon" aria-hidden="true">↑</div>
                            <div class="upload-text">上传图片</div>
                          </div>
                        </el-upload>

                        <div v-else class="upload-preview-inline">
                          <img :src="imagePreviewUrl" alt="" class="preview-img-inline" />
                        </div>

                        <button class="library-card" type="button" @click="openDefaultImagePicker">
                          <div class="upload-inner">
                            <div class="upload-icon" aria-hidden="true">库</div>
                            <div class="upload-text">从默认图片库选择图片</div>
                          </div>
                        </button>

                        <div class="upload-hint">
                          <div class="hint-line">图片大小不超过 2M</div>
                          <div class="hint-line">仅能上传 PNG/JPEG/JPG 类型图片</div>
                          <div class="hint-line">建议上传长宽相同尺寸的图片</div>
                        </div>
                      </div>
                    </el-form-item>
                  </div>

                  <div class="right">
                    <el-form-item label="菜品分类" prop="categoryId">
                      <el-select v-model="form.categoryId" placeholder="请选择分类" clearable class="category-select">
                        <el-option v-for="c in categoryOptions" :key="c.id" :label="c.name" :value="c.id" />
                      </el-select>
                    </el-form-item>
                  </div>
                </div>

                <el-form-item label="菜品描述">
                  <el-input v-model="form.description" type="textarea" :rows="4" placeholder="菜品描述，最长200字" maxlength="200" />
                </el-form-item>

                <div class="form-actions">
                  <button class="action-btn is-ghost" type="button" :disabled="saving" @click="gotoList">取消</button>
                  <button v-if="dishId && !loading && !detail" type="button" class="action-btn is-ghost retry-detail" @click="fetchDetail">
                    重新加载
                  </button>
                  <button class="action-btn is-primary" type="button" :disabled="!canSave" :class="{ 'is-loading': saving }" @click="submit">
                    <span class="btn-spinner" aria-hidden="true"></span>
                    <span class="btn-text">保存</span>
                  </button>
                </div>
              </el-form>
            </div>
          </div>
        </div>
      </div>

      <footer class="detail-bottombar">
        <img class="bottombar-ornament" :src="ornamentUrl" alt="" />
      </footer>
    </section>

    <DefaultImagePicker
      v-model="defaultImagePickerVisible"
      scene="dish"
      :current-url="form.image"
      @select="handleDefaultImageSelected"
    />
  </div>
</template>

<style scoped>
.dish-add-page {
  width: 100%;
  height: 100%;
  min-height: 100%;
  padding: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  flex: 1;
}

.detail-frame {
  width: 100%;
  max-width: none;
  margin: 0;
  border-radius: 0;
  overflow: hidden;
  position: relative;
  box-shadow: 0 18px 42px rgba(14, 16, 27, 0.14);
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100%;
}

.detail-topbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  height: 72px;
  background-color: #6e1d20;
  isolation: isolate;
  border-bottom: 3px solid #5c171a;
  box-shadow: 0 3px 0 0 #c8a84b;
  z-index: 1;
  overflow: hidden;
}
.detail-topbar::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: v-bind(ornamentCss);
  background-repeat: repeat-x;
  background-size: auto 100%;
  background-position: center;
  opacity: 0.25;
  mix-blend-mode: multiply;
  filter: brightness(0.62) contrast(1.35) saturate(1.1);
  pointer-events: none;
  z-index: 0;
}

.topbar-square {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 52px;
  height: 52px;
  background-image: v-bind(topSquareCss);
  background-repeat: no-repeat;
  background-size: 200% 100%;
  background-position: left center;
  pointer-events: none;
  z-index: 4;
}
.topbar-square-left {
  left: 8px;
  background-position: left center;
}
.topbar-square-right {
  right: 8px;
  background-position: right center;
}

.topbar-left {
  display: flex;
  align-items: center;
  padding-left: 64px;
  position: relative;
  z-index: 5;
}
.topbar-title {
  font-family: '喜鹊聚珍体 regular', var(--app-font-brand);
  font-size: 30px;
  font-weight: 900;
  letter-spacing: 3px;
  color: #e7c551;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.45);
  white-space: nowrap;
}
.topbar-right {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding-right: 64px;
  position: relative;
  z-index: 5;
}
.topbar-status-text {
  font-family: var(--app-font-brand);
  font-size: 18px;
  font-weight: 500;
  color: rgba(240, 235, 222, 0.9);
  letter-spacing: 0.5px;
  white-space: nowrap;
}
.topbar-close {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid rgba(240, 235, 222, 0.4);
  background: rgba(14, 16, 27, 0.18);
  color: rgba(240, 235, 222, 0.92);
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
  display: grid;
  place-items: center;
  transition: transform 180ms cubic-bezier(0.2, 0.9, 0.2, 1), background 180ms cubic-bezier(0.2, 0.9, 0.2, 1);
}
.topbar-close:hover {
  transform: translateY(-1px);
  background: rgba(14, 16, 27, 0.28);
}

.detail-body {
  position: relative;
  z-index: 1;
  padding: 24px 28px 22px;
  background: #e8e0cc;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.detail-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.card-border-outer {
  position: relative;
  background: #e8e0cc;
  border: 2px solid #8b1a1a;
  clip-path: polygon(
    14px 0%,
    calc(100% - 14px) 0%,
    100% 14px,
    100% calc(100% - 14px),
    calc(100% - 14px) 100%,
    14px 100%,
    0% calc(100% - 14px),
    0% 14px
  );
  padding: 8px;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.card-border-inner {
  border: 1px solid #8b1a1a;
  clip-path: polygon(
    10px 0%,
    calc(100% - 10px) 0%,
    100% 10px,
    100% calc(100% - 10px),
    calc(100% - 10px) 100%,
    10px 100%,
    0% calc(100% - 10px),
    0% 10px
  );
  background: #e8e0cc;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.dish-form {
  padding: 18px 22px 18px;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.form-grid {
  display: grid;
  grid-template-columns: 750px 1fr;
  gap: 28px;
  align-items: start;
}

.upload-row {
  display: flex;
  gap: 16px;
  align-items: center;
  flex-wrap: wrap;
}

:deep(.upload-card .el-upload),
.upload-preview-inline,
.library-card {
  width: 160px;
  height: 160px;
}

:deep(.upload-card .el-upload) {
  border-radius: 14px;
  border: 1px dashed rgba(14, 16, 27, 0.18);
  background: rgba(255, 255, 255, 0.55);
  display: grid;
  place-items: center;
  transition:
    transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    border-color 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    box-shadow 220ms cubic-bezier(0.2, 0.9, 0.2, 1);
}

:deep(.upload-card .el-upload:hover) {
  transform: translateY(-1px);
  border-color: rgba(110, 29, 32, 0.45);
  box-shadow: 0 16px 32px rgba(14, 16, 27, 0.12);
}

.upload-preview-inline {
  border-radius: 14px;
  border: 1px solid rgba(14, 16, 27, 0.18);
  background: rgba(255, 255, 255, 0.55);
  display: grid;
  place-items: center;
  overflow: hidden;
  transition: transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1);
}

.library-card {
  border-radius: 14px;
  border: 1px dashed rgba(110, 29, 32, 0.22);
  background: rgba(255, 255, 255, 0.55);
  display: grid;
  place-items: center;
  cursor: pointer;
  padding: 0;
  transition:
    transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    border-color 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    box-shadow 220ms cubic-bezier(0.2, 0.9, 0.2, 1);
}

.library-card:hover {
  transform: translateY(-1px);
}

.preview-img-inline {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.upload-inner {
  display: grid;
  place-items: center;
  gap: 10px;
  color: rgba(14, 16, 27, 0.75);
}

.upload-icon {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid rgba(14, 16, 27, 0.18);
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.6);
}

.upload-text {
  font-weight: 650;
}

.upload-hint {
  color: rgba(46, 52, 58, 0.72);
  font-size: 12px;
  line-height: 1.6;
  min-width: 240px;
}

.hint-line {
  white-space: nowrap;
}

:deep(.dish-form .el-input__wrapper),
:deep(.dish-form .el-select__wrapper),
:deep(.dish-form .el-textarea__inner) {
  border-radius: 14px;
}

:deep(.dish-form .el-form-item) {
  align-items: center;
}

:deep(.dish-form .el-form-item__label) {
  font-family: 'SimHei', '黑体', sans-serif;
  font-size: 16px;
  font-weight: 700;
  color: #0e101b;
  height: 40px;
  line-height: 40px;
  display: inline-flex;
  align-items: center;
}

.category-select {
  width: 50%;
  min-width: 240px;
}

.name-input,
.price-input {
  width: 350px;
}

.flavor-panel {
  width: 750px;
  flex: 1;
  border-radius: 14px;
  border: 1px dashed rgba(110, 29, 32, 0.28);
  background: rgba(255, 255, 255, 0.25);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.flavor-panel[data-open='false'] {
  padding: 0;
  border: none;
  background: transparent;
}

.flavor-head-title {
  font-family: '喜鹊聚珍体 regular', var(--app-font-brand);
  font-size: 18px;
  font-weight: 400;
  color: rgba(14, 16, 27, 0.78);
}

.flavor-rows {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.flavor-row {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) 64px;
  gap: 12px;
  align-items: center;
  width: 100%;
}

.flavor-value {
  width: 100%;
}

.flavor-delete {
  height: 30px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid rgba(110, 29, 32, 0.3);
  background: #6e1d20;
  color: #e8e0cc;
  cursor: pointer;
  font-weight: 700;
  letter-spacing: 0.3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 180ms cubic-bezier(0.2, 0.9, 0.2, 1), box-shadow 180ms cubic-bezier(0.2, 0.9, 0.2, 1);
}
.flavor-delete:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 18px rgba(14, 16, 27, 0.12);
}

.flavor-btn {
  width: 350px;
  height: 40px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid rgba(110, 29, 32, 0.18);
  background: rgba(231, 197, 81, 0.9);
  color: rgba(14, 16, 27, 0.86);
  font-weight: 650;
  cursor: pointer;
  transition: transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1), box-shadow 220ms cubic-bezier(0.2, 0.9, 0.2, 1);
}

.flavor-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 14px 26px rgba(14, 16, 27, 0.12);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 6px;
  margin-top: auto;
}

.action-btn {
  height: 42px;
  min-width: 112px;
  border-radius: 999px;
  border: 1px solid rgba(110, 29, 32, 0.14);
  background: rgba(255, 255, 255, 0.7);
  color: rgba(14, 16, 27, 0.86);
  font-weight: 700;
  letter-spacing: 0.4px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    transform 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    box-shadow 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    border-color 220ms cubic-bezier(0.2, 0.9, 0.2, 1),
    background 220ms cubic-bezier(0.2, 0.9, 0.2, 1);
}

.action-btn:hover {
  transform: translateY(-1px);
  border-color: rgba(110, 29, 32, 0.22);
  box-shadow: 0 14px 30px rgba(14, 16, 27, 0.12);
}

.action-btn:disabled {
  cursor: not-allowed;
  opacity: 0.82;
  transform: none;
}

.action-btn.is-primary {
  border-color: rgba(14, 16, 27, 0.18);
  background: rgba(14, 16, 27, 0.82);
  color: rgba(240, 235, 222, 0.96);
}

.btn-spinner {
  width: 0;
  height: 0;
  display: none;
}

.action-btn.is-loading .btn-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid rgba(240, 235, 222, 0.58);
  border-top-color: rgba(240, 235, 222, 0.96);
  animation: spin 900ms linear infinite;
  margin-right: 8px;
  vertical-align: -2px;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1100px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
  .upload-row {
    flex-wrap: wrap;
  }
  .topbar-title {
    font-size: 22px;
  }
  .detail-body {
    padding: 18px 14px 18px;
  }
  .topbar-right {
    padding-right: 18px;
  }
  .topbar-left {
    padding-left: 18px;
  }
  .topbar-square {
    display: none;
  }
}

.detail-bottombar {
  position: relative;
  z-index: 1;
  height: 40px;
  background-color: #6e1d20;
  isolation: isolate;
  border-top: 3px solid #5c171a;
  box-shadow: 0 -3px 0 0 #c8a84b;
  overflow: hidden;
}
.detail-bottombar::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: v-bind(ornamentCss);
  background-repeat: repeat-x;
  background-size: auto 100%;
  background-position: center;
  opacity: 0.25;
  mix-blend-mode: multiply;
  filter: brightness(0.62) contrast(1.35) saturate(1.1);
  pointer-events: none;
  z-index: 0;
}
.bottombar-ornament {
  display: block;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.22;
  mix-blend-mode: multiply;
  z-index: 1;
  pointer-events: none;
}
</style>
