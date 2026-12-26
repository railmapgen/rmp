import {
    Alert,
    AlertDescription,
    AlertIcon,
    AlertTitle,
    Badge,
    Box,
    Button,
    Checkbox,
    HStack,
    Icon,
    IconButton,
    Link,
    Menu,
    MenuButton,
    MenuItem,
    MenuList,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    Text,
} from '@chakra-ui/react';
import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import rmgRuntime from '@railmapgen/rmg-runtime';
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { MdDownload, MdImage, MdOpenInNew, MdSave, MdSaveAs } from 'react-icons/md';
import { Events } from '../../constants/constants';
import { GlobalAlertId } from '../../constants/global-alerts';
import { useRootDispatch, useRootSelector } from '../../redux';
import { setGlobalAlert } from '../../redux/runtime/runtime-slice';
import {
    downloadAs,
    downloadBlobAs,
    makeRenderReadySVGElement,
    shouldForceRmpInfo,
    SvgFontMode,
} from '../../util/download';
import { ExportCanvasSize, getExportCanvasSize, testExportCanvasSize } from '../../util/export-canvas';
import { isSafari } from '../../util/fonts';
import { calculateCanvasSize } from '../../util/helpers';
import { imageStoreIndexedDB } from '../../util/image-store-indexed-db';
import { stringifyParam } from '../../util/save';
import SubscriptionBadge from '../subscription-badge';
import { ToRmgModal } from './rmp-to-rmg';
import TermsAndConditionsModal from './terms-and-conditions';

const PNG_EXPORT_SCALES = [25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];

const getTauriUrl = () => {
    const baseUrl = 'https://ghfast.top/https://github.com/railmapgen/railmapgen.github.io/releases/download';
    const d = new Date();
    const tag = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}01`;
    const ver = `${String(d.getFullYear()).slice(-2)}.${d.getMonth() + 1}.1`;
    const platform = navigator.platform;
    const suffix = platform.includes('Linux')
        ? 'amd64.AppImage'
        : platform.includes('Mac')
          ? 'aarch64.dmg'
          : 'x64-setup.exe';
    return baseUrl + `/tauri-${tag}/Rail.Map.Toolkit_${ver}_${suffix}`;
};

export default function DownloadActions() {
    const dispatch = useRootDispatch();
    const {
        activeSubscriptions: { RMP_EXPORT },
    } = useRootSelector(state => state.account);
    const {
        telemetry: { project: isAllowProjectTelemetry },
    } = useRootSelector(state => state.app);
    const { languages } = useRootSelector(state => state.fonts);
    const param = useRootSelector(state => state.param);
    const { existsNodeTypes } = useRootSelector(state => state.runtime);
    const isAllowAppTelemetry = rmgRuntime.isAllowAnalytics();
    const isTauri = rmgRuntime.isTauri();
    const { t } = useTranslation();

    const graph = React.useRef(window.graph);
    const [format, setFormat] = React.useState('png' as 'png' | 'svg');
    const formatOptions = {
        png: t('header.download.png'),
        svg: t('header.download.svg'),
    };
    const [svgVersion, setSvgVersion] = React.useState(2 as 1.1 | 2);
    const [svgFontMode, setSvgFontMode] = React.useState<SvgFontMode>('embed');
    // SVG 1.1 targets Adobe Illustrator, which does not support embedded WOFF2 @font-face rules.
    // Derive the effective mode instead of mutating svgFontMode so switching 2 -> 1.1 -> 2 restores the SVG 2 choice.
    const effectiveSvgFontMode: SvgFontMode = svgVersion === 1.1 && svgFontMode === 'embed' ? 'none' : svgFontMode;
    const svgFontHelper =
        svgVersion === 1.1 && effectiveSvgFontMode === 'none'
            ? t('header.download.svgFontHelpers.svg11')
            : effectiveSvgFontMode === 'embed'
              ? t('header.download.svgFontHelpers.embed')
              : t('header.download.svgFontHelpers.none');
    const [scale, setScale] = React.useState(param.present.mapEnabled ? 400 : 200);
    const scaleOptions: { [k: number]: string } = Object.fromEntries(PNG_EXPORT_SCALES.map(v => [v, `${v}%`]));
    const [isCanvasSizeSupported, setIsCanvasSizeSupported] = React.useState<boolean>();
    const [isTransparent, setIsTransparent] = React.useState(false);
    const fields: RmgFieldsField[] = [
        {
            type: 'select',
            label: t('header.download.format'),
            value: format,
            options: formatOptions,
            onChange: value => {
                const nextFormat = value === 'png' ? 'png' : 'svg';
                setFormat(nextFormat);
                if (nextFormat === 'png') setIsCanvasSizeSupported(undefined);
            },
        },
    ];
    const svgFields: RmgFieldsField[] = [
        {
            type: 'select',
            label: t('header.download.svgVersion'),
            value: svgVersion,
            options: { 1.1: t('header.download.svg1.1'), 2: t('header.download.svg2') },
            onChange: value => setSvgVersion(value as 1.1 | 2),
            minW: 'full',
        },
        {
            type: 'select',
            label: t('header.download.svgFonts'),
            value: effectiveSvgFontMode,
            options: {
                embed: t('header.download.svgFontOptions.embed'),
                none: t('header.download.svgFontOptions.none'),
            },
            disabledOptions: svgVersion === 1.1 ? ['embed'] : [],
            helper: svgFontHelper,
            onChange: value => setSvgFontMode(value === 'none' ? 'none' : 'embed'),
            minW: 'full',
        },
    ];
    const pngFields: RmgFieldsField[] = [
        {
            type: 'select',
            label: t('header.download.scale'),
            value: scale,
            options: scaleOptions,
            onChange: value => {
                setScale(Number(value));
                setIsCanvasSizeSupported(undefined);
            },
            minW: 'full',
        },
        {
            type: 'switch',
            label: t('header.download.transparent'),
            isChecked: isTransparent,
            onChange: setIsTransparent,
            minW: 'full',
            oneLine: true,
        },
    ];
    const [isDownloadModalOpen, setIsDownloadModalOpen] = React.useState(false);
    const [isTermsAndConditionsModalOpen, setIsTermsAndConditionsModalOpen] = React.useState(false);
    const [isAttachSelected, setIsAttachSelected] = React.useState(false);
    const [isTermsAndConditionsSelected, setIsTermsAndConditionsSelected] = React.useState(false);
    const [isDownloadRunning, setIsDownloadRunning] = React.useState(false);
    const [isToRmgOpen, setIsToRmgOpen] = React.useState(false);
    const lastBlockedKeyRef = React.useRef<string | undefined>(undefined);
    const isRmpInfoForced = shouldForceRmpInfo(existsNodeTypes, RMP_EXPORT);

    React.useEffect(() => {
        if (!isDownloadModalOpen) {
            lastBlockedKeyRef.current = undefined;
            return;
        }
        if (format === 'png' && isCanvasSizeSupported === false && isAllowAppTelemetry) {
            const blockedKey = `${scale}-${isTauri}-${RMP_EXPORT}`;
            if (lastBlockedKeyRef.current !== blockedKey) {
                lastBlockedKeyRef.current = blockedKey;
                rmgRuntime.event(Events.EXPORT_BLOCKED, {
                    scale,
                    isTauri,
                    hasExportSub: RMP_EXPORT,
                });
            }
        }
    }, [format, isAllowAppTelemetry, isCanvasSizeSupported, isDownloadModalOpen, RMP_EXPORT, scale]);

    React.useEffect(() => {
        setScale(param.present.mapEnabled ? 400 : 200);
        setIsCanvasSizeSupported(undefined);
    }, [param.present.mapEnabled]);

    React.useEffect(() => {
        if (!isDownloadModalOpen || format !== 'png') return;

        let isCancelled = false;
        const testSelectedCanvasSize = async () => {
            const { xMin, yMin, xMax, yMax } = calculateCanvasSize(graph.current);
            const exportCanvasSize = getExportCanvasSize(xMax - xMin, yMax - yMin, scale);
            const isSupported = await testExportCanvasSize(exportCanvasSize);
            if (!isCancelled) setIsCanvasSizeSupported(isSupported);
        };
        testSelectedCanvasSize().catch(error => {
            console.error('Failed to test export canvas size', error);
            if (!isCancelled) setIsCanvasSizeSupported(false);
        });

        // A slower result for the previous scale must not overwrite the latest
        // selection when users move quickly through the scale options.
        return () => {
            isCancelled = true;
        };
    }, [format, isDownloadModalOpen, scale]);

    React.useEffect(() => {
        if (isDownloadModalOpen && isRmpInfoForced) {
            setIsAttachSelected(false);
        }
    }, [isDownloadModalOpen, isRmpInfoForced]);

    const handleDownloadJson = async () => {
        if (isAllowAppTelemetry)
            rmgRuntime.event(
                Events.DOWNLOAD_PARAM,
                isAllowProjectTelemetry ? { numberOfNodes: graph.current.order, numberOfEdges: graph.current.size } : {}
            );
        const images: { id: string; base64: string }[] = [];
        for (const id of graph.current.filterNodes(
            (id: string, attr: any) =>
                id.startsWith('misc_node') && attr.type === 'image' && attr['image']?.href !== undefined
        )) {
            const attr = graph.current.getNodeAttributes(id)['image']!;
            if (attr.href && attr.href.startsWith('img-l') && (await imageStoreIndexedDB.has(attr.href))) {
                images.push({ id: attr.href, base64: (await imageStoreIndexedDB.get(attr.href))! });
            }
        }
        downloadAs(`RMP_${new Date().valueOf()}.json`, 'application/json', stringifyParam(param, images));
    };
    // thanks to this article that includes all steps to convert a svg to a png
    // https://levelup.gitconnected.com/draw-an-svg-to-canvas-and-download-it-as-image-in-javascript-f7f7713cf81f
    const handleDownload = async () => {
        if (
            format === 'png' &&
            (isCanvasSizeSupported === undefined || (isCanvasSizeSupported === false && (!isTauri || !RMP_EXPORT)))
        ) {
            return;
        }

        setIsDownloadRunning(true);
        let exportStatus: 'success' | 'error' = 'success';
        try {
            let exportCanvasSize: ExportCanvasSize | undefined;
            if (format === 'png') {
                const { xMin, yMin, xMax, yMax } = calculateCanvasSize(graph.current);
                exportCanvasSize = getExportCanvasSize(xMax - xMin, yMax - yMin, scale);
            }

            const exportFontMode: SvgFontMode = format === 'svg' ? effectiveSvgFontMode : 'embed';
            const exportSvgVersion: 1.1 | 2 = format === 'svg' ? svgVersion : 2;
            const { elem } = await makeRenderReadySVGElement(
                graph.current,
                param.present.mapEnabled,
                isAttachSelected,
                exportFontMode,
                languages,
                isRmpInfoForced,
                exportSvgVersion
            );
            // white spaces will be converted to &nbsp; and will fail the canvas render process
            // in fact other named characters might also break such as `& -> &amp;`, let's fix if someone reports
            // ASCII control characters will also break the rendering, reported in #1224
            const svgString = elem.outerHTML.replace(/&nbsp;/g, ' ').replace(/\p{Cc}/gu, '');

            if (format === 'svg') {
                downloadAs(`RMP_${new Date().valueOf()}.svg`, 'image/svg+xml', svgString);
                return;
            }

            // always use resvg as mac has saving issues with downloadAs tauri-apps/tauri#4633
            if (isTauri) {
                // note mtr fonts are replaced in Tauri/resvg
                // Keep passing isSystemFontsOnly: false for backwards compatibility with Tauri's render_image command signature.
                // @ts-expect-error
                await window.parent.__TAURI__.core.invoke('render_image', {
                    svgString,
                    scale,
                    isTransparent,
                    isSystemFontsOnly: false,
                });
                return;
            }

            // fall back to canvas rendering

            // append to document before encoding the SVG for browser canvas rendering
            document.body.appendChild(elem);
            let src: string;
            try {
                src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgString)));
            } finally {
                elem.remove();
            }

            // prepare a clean canvas to be drawn on
            const canvas = document.createElement('canvas');
            const { width: canvasWidth, height: canvasHeight } = exportCanvasSize!;
            canvas.width = canvasWidth;
            canvas.height = canvasHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context is unavailable');

            // Keep exported images independent from the editor color mode.
            if (!isTransparent) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvasWidth, canvasHeight);
            }

            await new Promise<void>((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                    setTimeout(
                        () => {
                            try {
                                ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
                                canvas.toBlob(blob => {
                                    try {
                                        if (!blob) {
                                            // The canvas size is bigger than the current browser can support.
                                            exportStatus = 'error';
                                            dispatch(
                                                setGlobalAlert({
                                                    id: GlobalAlertId.DownloadImageTooBig,
                                                    status: 'error',
                                                    message: t('header.download.imageTooBig'),
                                                })
                                            );
                                            resolve();
                                            return;
                                        }
                                        downloadBlobAs(`RMP_${new Date().valueOf()}.png`, blob);
                                        resolve();
                                    } catch (error) {
                                        reject(error);
                                    }
                                }, 'image/png');
                            } catch (error) {
                                reject(error);
                            }
                        },
                        isSafari() ? 2000 : 0
                    );
                };
                img.onerror = () => reject(new Error('Failed to load the generated SVG image'));
                img.src = src;
            });
        } catch (error) {
            exportStatus = 'error';
            console.error('Failed to export image', error);
        } finally {
            if (isAllowAppTelemetry) {
                rmgRuntime.event(Events.DOWNLOAD_IMAGES, {
                    format,
                    ...(format === 'png' ? { scale } : { svgVersion }),
                    isTauri,
                    isSystemFontsOnly,
                    isAttachInfo: isAttachSelected || isRmpInfoForced,
                    status: exportStatus,
                    ...(isAllowProjectTelemetry
                        ? {
                              numberOfNodes: graph.current.order,
                              numberOfEdges: graph.current.size,
                              mapEnabled: param.present.mapEnabled,
                          }
                        : {}),
                });
            }
            setIsDownloadRunning(false);
        }
    };

    return (
        <Menu id="download">
            <MenuButton as={IconButton} size="sm" variant="ghost" icon={<MdDownload />} />
            <MenuList>
                <MenuItem icon={<MdSave />} onClick={() => handleDownloadJson()}>
                    {t('header.download.config')}
                </MenuItem>
                <MenuItem icon={<MdSaveAs />} onClick={() => setIsToRmgOpen(true)}>
                    {t('header.download.2rmg.title')}
                    <Badge ml="1" colorScheme="green">
                        {t('New')}
                    </Badge>
                </MenuItem>
                <MenuItem
                    icon={<MdImage />}
                    onClick={() => {
                        setIsCanvasSizeSupported(undefined);
                        setIsDownloadModalOpen(true);
                    }}
                >
                    {t('header.download.image')}
                </MenuItem>
            </MenuList>

            <Modal
                size="2xl"
                isOpen={isDownloadModalOpen}
                onClose={() => setIsDownloadModalOpen(false)}
                lockFocusAcrossFrames={false}
            >
                <ModalOverlay />
                <ModalContent>
                    <ModalHeader>{t('header.download.image')}</ModalHeader>
                    <ModalCloseButton />

                    <ModalBody>
                        <RmgFields fields={fields} />
                        {format === 'svg' && <RmgFields fields={svgFields} />}
                        {format === 'png' && <RmgFields fields={pngFields} />}
                        <br />
                        <HStack>
                            <Checkbox
                                id="share_info"
                                isChecked={isAttachSelected}
                                isDisabled={isRmpInfoForced}
                                onChange={e => setIsAttachSelected(e.target.checked)}
                            >
                                <Text>
                                    {t('header.download.shareInfo1')}
                                    <Link color="teal.500" href="https://railmapgen.org/rmp">
                                        {t('header.about.rmp')} <Icon as={MdOpenInNew} />
                                    </Link>
                                    {t('header.download.shareInfo2')}
                                </Text>
                            </Checkbox>
                            {isRmpInfoForced && (
                                <SubscriptionBadge subscription="RMP_EXPORT" gate="export_watermark" ml="1" />
                            )}
                        </HStack>
                        <Checkbox
                            id="agree_terms"
                            isChecked={isTermsAndConditionsSelected}
                            onChange={e => setIsTermsAndConditionsSelected(e.target.checked)}
                        >
                            <Text>
                                {t('header.download.termsAndConditionsInfo')}
                                <Link color="teal.500" onClick={() => setIsTermsAndConditionsModalOpen(true)}>
                                    {t('header.download.termsAndConditions')} <Icon as={MdOpenInNew} />
                                </Link>
                                {t('header.download.period')}
                            </Text>
                        </Checkbox>

                        {isRmpInfoForced && (
                            <Alert status="error" mt="4">
                                <AlertIcon />
                                <Box>
                                    <AlertTitle>{t('header.download.rmpInfoSpecificNodeExists')}</AlertTitle>
                                </Box>
                            </Alert>
                        )}
                        {format === 'png' && isCanvasSizeSupported === false && !isTauri && (
                            <Alert status="error" mt="4">
                                <AlertIcon />
                                <Box>
                                    <AlertTitle>{t('header.download.disabledScaleOptions')}</AlertTitle>
                                    <AlertDescription>
                                        <Trans
                                            i18nKey="header.download.disabledScaleOptionsSolution"
                                            components={{
                                                link1: (
                                                    <Link
                                                        color="teal.500"
                                                        textDecoration="underline"
                                                        cursor="pointer"
                                                        href="https://ifdian.net/item/9c8b220c614311efab2d52540025c377"
                                                        target="_blank"
                                                    />
                                                ),
                                                link2: (
                                                    <Link
                                                        color="teal.500"
                                                        textDecoration="underline"
                                                        cursor="pointer"
                                                        href={getTauriUrl()}
                                                        onClick={() => {
                                                            if (isAllowAppTelemetry) {
                                                                rmgRuntime.event(Events.CLICK_DOWNLOAD_DESKTOP, {
                                                                    source: 'export_blocked',
                                                                });
                                                            }
                                                        }}
                                                    />
                                                ),
                                            }}
                                        />
                                    </AlertDescription>
                                </Box>
                            </Alert>
                        )}
                        {format === 'png' && isCanvasSizeSupported === false && isTauri && !RMP_EXPORT && (
                            <Alert status="error" mt="4">
                                <AlertIcon />
                                <Box>
                                    <AlertTitle>{t('header.download.disabledScaleOptions')}</AlertTitle>
                                    <AlertDescription>
                                        {t('subscription.required', {
                                            subscription: t('RMP_EXPORT'),
                                        })}
                                    </AlertDescription>
                                </Box>
                            </Alert>
                        )}
                    </ModalBody>

                    <ModalFooter>
                        <HStack>
                            <Button
                                id="download_button"
                                colorScheme="teal"
                                variant="outline"
                                size="sm"
                                isDisabled={
                                    !isTermsAndConditionsSelected ||
                                    // Wait for the exact-size probe before allowing a PNG export.
                                    (format === 'png' && isCanvasSizeSupported === undefined) ||
                                    // disable if the user is using a scale that is too big for the current browser
                                    (format === 'png' && isCanvasSizeSupported === false && !isTauri) ||
                                    // disable if the user is in Tauri and the scale is too big to render without a subscription
                                    (format === 'png' && isCanvasSizeSupported === false && isTauri && !RMP_EXPORT)
                                }
                                isLoading={isDownloadRunning}
                                onClick={handleDownload}
                            >
                                {t('header.download.confirm')}
                            </Button>
                        </HStack>
                    </ModalFooter>

                    <TermsAndConditionsModal
                        isOpen={isTermsAndConditionsModalOpen}
                        onClose={() => setIsTermsAndConditionsModalOpen(false)}
                    />
                </ModalContent>
            </Modal>

            <ToRmgModal isOpen={isToRmgOpen} onClose={() => setIsToRmgOpen(false)} />
        </Menu>
    );
}
