<template>
  <view>
    <uni-nav-bar left-icon="back" leftIcon="arrowleft" title="个人中心" statusBar="true" fixed="true"
      color="#ffffff" backgroundColor="#6E1D20" @clickLeft="goBack()" />
    <view class="my-center">
      <view class="my_info">
        <view class="head">
          <image class="head_image" :src="psersonUrl" />
        </view>
        <view class="phone_name">
          <view class="name">
            <text class="name_text">{{nickName}}</text>
            <image v-if="gender===2" class="name_type" src="../../static/girl.png" />
            <image v-if="gender===1" class="name_type" src="../../static/boy.png" />
          </view>
          <view class="phone"><text class="phone_text">{{phoneNumber}}</text></view>
        </view>
      </view>
      <view class="container">
        <view class="box address_order">
          <view class="address" @tap="goAddress">
            <image class="location" src="../../static/address.png" />
            <text class="address_word">地址管理</text>
            <image class="to_right" src="../../static/toRight.png" />
          </view>
          <view class="order" @tap="goOrder">
            <image class="location" src="../../static/order.png" />
            <text class="order_word">历史订单</text>
            <image class="to_right" src="../../static/toRight.png" />
          </view>
          <navigator url="/pages/customer-service/index" class="order service">
            <image class="location" src="../../static/service.png" />
            <text class="order_word">客服消息</text>
            <image class="to_right" src="../../static/toRight.png" />
          </navigator>
          <navigator url="/pages/ai-assistant/index" class="order service">
            <image class="location" src="../../static/image27.png" />
            <text class="order_word">AI智能助手</text>
            <image class="to_right" src="../../static/toRight.png" />
          </navigator>
        </view>
        <view v-if="recentOrdersList.length" class="recent">
          <text class="order_line">最近订单</text>
        </view>
        <scroll-view :style="'height:'+scrollH+'px;'" scroll-y="true" @scrolltolower="lower">
          <view class="main recent_orders">
            <view v-for="(item, index) in recentOrdersList" :key="index" class="box order_lists">
              <view class="date_type">
                <text class="time">{{item.orderTime}}</text>
                <text class="type status">{{statusWord(item.status,getOvertime(item.orderTime))}}</text>
              </view>
              <view class="orderBox" @tap="goDetail(item.id)">
                <view class="food_num">
                  <scroll-view class="pic" style="width:100%;overflow:hidden;white-space:nowrap;" scroll-x="true">
                    <view v-for="(num, y) in item.orderDetailList" :key="y" class="food_num_item">
                      <view class="img">
                        <image :key="historicalImage(num)" :src="historicalImage(num)"
                          :data-history-src="historicalImage(num)" :data-history-row="historicalImageRow(num)"
                          @error="historicalImageError(num, $event)" />
                      </view>
                      <view class="food">{{num.name}}</view>
                    </view>
                  </scroll-view>
                </view>
                <view class="numAndAum">
                  <view><text>{{'￥'+item.amount.toFixed(2)}}</text></view>
                  <view><text>{{'共'+numes(item.orderDetailList).count+'件'}}</text></view>
                </view>
              </view>
              <view class="againBtn">
                <button class="new_btn" type="default" :disabled="reordering" @tap="oneOrderFun(item.id)">再来一单</button>
                <button v-if="item.status===1 && getOvertime(item.orderTime)>0" class="new_btn btn"
                  type="default" @tap="goDetail(item.id)">去支付</button>
              </view>
            </view>
          </view>
          <reach-bottom v-if="loading" :loadingText="loadingText" />
        </scroll-view>
      </view>
    </view>
  </view>
</template>
<script>
import page from './my.js';
export default page;
</script>
<style>
@charset "UTF-8";
/**
 * 这里是uni-app内置的常用样式变量
 *
 * uni-app 官方扩展插件及插件市场（https://ext.dcloud.net.cn）上很多三方插件均使用了这些样式变量
 * 如果你是插件开发者，建议你使用scss预处理，并在插件代码中直接使用这些变量（无需 import 这个文件），方便用户通过搭积木的方式开发整体风格一致的App
 *
 */
/**
 * 如果你是App开发者（插件使用者），你可以通过修改这些变量来定制自己的插件主题，实现自定义主题功能
 *
 * 如果你的项目同样使用了scss预处理，你也可以直接在你的 scss 代码中使用如下变量，同时无需 import 这个文件
 */
/* 颜色变量 */
/* 行为相关颜色 */
/* 文字基本颜色 */
/* 背景颜色 */
/* 边框颜色 */
/* 尺寸变量 */
/* 文字尺寸 */
/* 图片尺寸 */
/* Border Radius */
/* 水平间距 */
/* 垂直间距 */
/* 透明度 */
/* 文章场景相关 */
.my-center.data-v-0be17cc6 {
  background: #f6f6f6;
  height: 100%;
}
.my-center .my_info.data-v-0be17cc6 {
  height: 172rpx;
  width: 750rpx;
  background-color: #6E1D20;
  display: flex;
}
.my-center .my_info .head.data-v-0be17cc6 {
  width: 172rpx;
  height: 172rpx;
  margin: auto;
  text-align: center;
}
.my-center .my_info .head .head_image.data-v-0be17cc6 {
  width: 116rpx;
  height: 116rpx;
  line-height: 172rpx;
  vertical-align: top;
  margin: 20rpx auto;
  border-radius: 50%;
  background-color: #fff;
}
.my-center .my_info .phone_name.data-v-0be17cc6 {
  flex: 1;
  margin: auto;
}
.my-center .my_info .phone_name .name .name_text.data-v-0be17cc6 {
  font-size: 32rpx;
  opacity: 1;
  font-family: PingFangSC, PingFangSC-Medium;
  font-weight: 550;
  text-align: left;
  color: #EEE6DC;
  height: 44rpx;
  line-height: 44rpx;
  margin-right: 12rpx;
}
.my-center .my_info .phone_name .name .name_type.data-v-0be17cc6 {
  width: 32rpx;
  height: 32rpx;
  vertical-align: middle;
  margin-bottom: 6rpx;
}
.my-center .my_info .phone_name .phone .phone_text.data-v-0be17cc6 {
  height: 40rpx;
  opacity: 1;
  font-size: 28rpx;
  font-family: PingFangSC, PingFangSC-Regular;
  font-weight: 400;
  text-align: left;
  color: #EEE6DC;
  line-height: 40rpx;
}
.my-center .container.data-v-0be17cc6 {
  margin-top: 20rpx;
  height: calc(100% - 194rpx);
}
.my-center .container .address_order.data-v-0be17cc6 {
  width: 710rpx;
  min-height: 400rpx;
  height: auto;
  margin: 20rpx auto;
  margin-top: 0;
}
.my-center .container .address_order .address.data-v-0be17cc6 {
  line-height: 100rpx;
  position: relative;
}
.my-center .container .address_order .address .location.data-v-0be17cc6 {
  width: 34rpx;
  height: 36rpx;
  margin-right: 8rpx;
  vertical-align: middle;
  margin-bottom: 4rpx;
  padding-left: 30rpx;
}
.my-center .container .address_order .address .address_word.data-v-0be17cc6 {
  opacity: 1;
  font-size: 28rpx;
  font-family: PingFangSC, PingFangSC-Regular;
  font-weight: 400;
  text-align: center;
  color: #333333;
  line-height: 40rpx;
}
.my-center .container .address_order .address .to_right.data-v-0be17cc6 {
  width: 30rpx;
  height: 30rpx;
  vertical-align: middle;
  margin-bottom: 10rpx;
  position: absolute;
  top: 50%;
  right: 20rpx;
  -webkit-transform: translateY(-50%);
          transform: translateY(-50%);
}
.my-center .container .address_order .order.data-v-0be17cc6 {
  line-height: 100rpx;
  position: relative;
  border-top: 1px dashed #ebebeb;
  margin-left: 30rpx;
  margin-right: 20rpx;
}
.my-center .container .address_order .order .location.data-v-0be17cc6 {
  width: 34rpx;
  height: 36rpx;
  margin-right: 8rpx;
  vertical-align: middle;
  margin-bottom: 4rpx;
}
.my-center .container .address_order .order .order_word.data-v-0be17cc6 {
  opacity: 1;
  font-size: 28rpx;
  font-family: PingFangSC, PingFangSC-Regular;
  font-weight: 400;
  text-align: center;
  color: #333333;
  line-height: 40rpx;
}
.my-center .container .address_order .order .to_right.data-v-0be17cc6 {
  width: 30rpx;
  height: 30rpx;
  vertical-align: middle;
  color: #fff;
  position: absolute;
  top: 50%;
  right: 0;
  -webkit-transform: translateY(-50%);
          transform: translateY(-50%);
}
.my-center .container .recent.data-v-0be17cc6 {
  height: 60rpx;
  padding: 0 16rpx 0 22rpx;
}
.my-center .container .recent .order_line.data-v-0be17cc6 {
  opacity: 1;
  font-size: 28rpx;
  font-family: PingFangSC, PingFangSC-Medium;
  font-weight: 550;
  text-align: left;
  color: #333333;
  line-height: 60rpx;
  letter-spacing: 0px;
  display: block;
  width: 100%;
  padding-left: 6rpx;
}
.my-center .container .quit.data-v-0be17cc6 {
  width: 710rpx;
  height: 100rpx;
  opacity: 1;
  background: #ffffff;
  border-radius: 12rpx;
  margin: 20rpx auto;
  font-size: 30rpx;
  font-family: PingFangSC, PingFangSC-Medium;
  font-weight: 500;
  text-align: center;
  color: #333333;
  line-height: 100rpx;
  position: fixed;
  bottom: 50rpx;
  left: 20rpx;
}
.data-v-0be17cc6 .uni-navbar--border {
  border-width: 0 !important;
}


</style>
