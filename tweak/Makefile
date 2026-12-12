# Nexcord Mobile, the iOS version of Nexcord
# Copyright (c) 2026 Nexus Inc. NEX
# SPDX-License-Identifier: GPL-3.0-or-later

TARGET := iphone:clang:latest:15.0
ARCHS = arm64
INSTALL_TARGET_PROCESSES = Discord
THEOS_PACKAGE_SCHEME = rootless

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = NexcordTweak
NexcordTweak_FILES = Tweak.x
NexcordTweak_CFLAGS = -fobjc-arc

include $(THEOS_MAKE_PATH)/tweak.mk
