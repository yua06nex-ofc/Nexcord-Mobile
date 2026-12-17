# Nexcord Mobile, the iOS version of Nexcord
# Copyright (c) 2026 Axiethic Ltd NEX
# SPDX-License-Identifier: GPL-3.0-or-later

TARGET := iphone:clang:latest:15.0
ARCHS = arm64
INSTALL_TARGET_PROCESSES = Discord
THEOS_PACKAGE_SCHEME = rootless

PACKAGE_VERSION = $(shell grep '^Version:' control | cut -d' ' -f2)

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = NexcordTweak
NexcordTweak_FILES = Tweak.x Sideloading.x $(wildcard Sources/*.m)
NexcordTweak_CFLAGS = -fobjc-arc -DNX_VERSION=\"$(PACKAGE_VERSION)\"
NexcordTweak_FRAMEWORKS = Foundation UIKit QuartzCore Security AVFoundation CoreMedia PhotosUI
# CydiaSubstrate に頼らず ObjC ランタイムで差し替える。脱獄なしの IPA でもそのまま動く
NexcordTweak_LOGOS_DEFAULT_GENERATOR = internal

BUNDLE_NAME = NexcordResources
NexcordResources_INSTALL_PATH = /Library/Application Support
NexcordResources_RESOURCE_DIRS = Resources

include $(THEOS_MAKE_PATH)/tweak.mk
include $(THEOS_MAKE_PATH)/bundle.mk
